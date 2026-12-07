// OpenMarket access links：买家付款后发指标邀请链接，退款/停用时撤销。
// 端点与实测行为见 skills/ecommerce/cffk-storefront-code/references/openmarket-access-links.md
// 实测要点：同 ref 重复创建返回同一 URL（幂等）；撤销后 GET ref 变 404（真删除）。
import { env } from "@/server/env";

const BASE = "https://registry.openmarket.xyz";
const TIMEOUT_MS = 10000;
const DEFAULT_PACKAGE = "@mu_dingx/mu-e81w";

/** SKU 固定内容写 `openmarket:<packageId>` 即启用外部授权交付 */
export const SKU_PREFIX = "openmarket:";

type OmEnv = {
  /** 旧的单包密钥，仅对它自己的包生效 */
  OPENMARKET_KEY?: string;
  /** 旧单包密钥对应的包 id */
  OPENMARKET_PKG?: string;
  /** 多包密钥映射（推荐）：JSON，形如 {"@scope/a":"omk_xxx","@scope/b":"omk_yyy"} */
  OPENMARKET_KEYS?: string;
};
type OmError = { error?: { code?: string; message?: string } };

/**
 * 每个 Indicator 有自己独立的 access key（一把钥匙只能开它自己的包），
 * 所以按包名查钥匙：OPENMARKET_KEYS(JSON 映射) 优先，查不到再退回旧的单密钥。
 */
function resolveKey(pkg: string, conf: OmEnv): string {
  const raw = (conf.OPENMARKET_KEYS || "").trim();
  if (raw.length > 0) {
    let map: unknown;
    try { map = JSON.parse(raw); } catch { throw new Error("OPENMARKET_KEYS_INVALID_JSON"); }
    if (!map || typeof map !== "object" || Array.isArray(map)) throw new Error("OPENMARKET_KEYS_INVALID_JSON");
    const hit = (map as Record<string, unknown>)[pkg];
    if (typeof hit === "string" && hit.trim().length > 0) return hit.trim();
  }
  const legacyPkg = conf.OPENMARKET_PKG || DEFAULT_PACKAGE;
  if (conf.OPENMARKET_KEY && legacyPkg === pkg) return conf.OPENMARKET_KEY;
  throw new Error("OPENMARKET_KEY_MISSING_FOR_PACKAGE");
}

function config(pkgOverride?: string) {
  const conf = env as unknown as OmEnv;
  const pkg = pkgOverride || conf.OPENMARKET_PKG || DEFAULT_PACKAGE;
  return { key: resolveKey(pkg, conf), pkg: pkg };
}

/** 默认授权有效期（天），SKU 内容里可用 `|30` 覆盖 */
export const DEFAULT_TTL_DAYS = 365;

/** days = 0 表示买断（永久），否则为有效天数 */
export type SkuContent = { pkg: string; days: number };

/**
 * 解析 SKU 固定内容。
 *   openmarket:@mu_dingx/mu-e81w        → 包名 + 默认 365 天
 *   openmarket:@mu_dingx/mu-e81w|30     → 包名 + 30 天（月付订阅用这个）
 */
export function parseSkuContent(content: string | null | undefined): SkuContent | null {
  const value = (content || "").trim();
  if (!value.startsWith(SKU_PREFIX)) return null;
  const rest = value.slice(SKU_PREFIX.length);
  const sep = rest.indexOf("|");
  const pkg = (sep >= 0 ? rest.slice(0, sep) : rest).trim();
  if (pkg.length === 0) return null;
  if (sep < 0) return { pkg: pkg, days: DEFAULT_TTL_DAYS };
  const tail = rest.slice(sep + 1).trim().toLowerCase();
  // 0 / forever / 永久 -> 买断，until 传 null
  if (tail === "0" || tail === "forever" || tail === "永久") return { pkg: pkg, days: 0 };
  const daysRaw = Number(tail);
  return { pkg: pkg, days: Number.isFinite(daysRaw) && daysRaw > 0 ? Math.floor(daysRaw) : DEFAULT_TTL_DAYS };
}

export function packageFromSkuContent(content: string | null | undefined): string | null {
  const parsed = parseSkuContent(content);
  return parsed ? parsed.pkg : null;
}

async function call(method: string, pkgOverride: string | undefined, path: string, body?: unknown) {
  const conf = config(pkgOverride);
  const headers: Record<string, string> = { Authorization: "Bearer " + conf.key };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(BASE + "/v1/packages/" + conf.pkg + path, {
    method: method,
    headers: headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  let json: unknown = null;
  try { json = text.length > 0 ? JSON.parse(text) : null; } catch { json = null; }
  return { status: response.status, ok: response.ok, text: text, json: json };
}

function errorCode(status: number, json: unknown): string {
  const parsed = json as OmError | null;
  const code = parsed && parsed.error && parsed.error.code ? parsed.error.code : "unknown";
  return "OPENMARKET_" + String(status) + "_" + code;
}

export type AccessLink = { ref: string; url: string; state: string };
/** until 为 null 表示永久 */
export type AccessLinkRecord = { ref: string; until: string | null; since: string; via: string; state: string };
export type AccessRoster = { total: number; endingSoon: number; waiting: number; bySource: Record<string, number> };

/** 创建或更新授权链接。同 ref 幂等：重复调用返回同一 URL，只更新 until。until 传 null = 永久。 */
export async function createAccessLink(ref: string, until: string | null, pkgOverride?: string): Promise<AccessLink> {
  const result = await call("POST", pkgOverride, "/access/links/batch", { links: [{ ref: ref, until: until }] });
  if (!result.ok) throw new Error(errorCode(result.status, result.json));
  const payload = result.json as { links?: Array<Partial<AccessLink>> } | null;
  const link = payload && payload.links ? payload.links[0] : undefined;
  if (!link || typeof link.url !== "string" || link.url.length === 0) throw new Error("OPENMARKET_LINK_MISSING");
  return {
    ref: typeof link.ref === "string" ? link.ref : ref,
    url: link.url,
    state: typeof link.state === "string" ? link.state : "",
  };
}

/** 撤销授权链接。已不存在时返回 revoked:false，不抛错，可安全重放。 */
export async function revokeAccessLink(ref: string, pkgOverride?: string): Promise<{ revoked: boolean }> {
  const result = await call("DELETE", pkgOverride, "/access/ref:" + encodeURIComponent(ref));
  if (result.status === 204 || result.status === 200) return { revoked: true };
  if (result.status === 404) return { revoked: false };
  throw new Error(errorCode(result.status, result.json));
}

/** 查单个链接状态：state 初始为 waiting（买家未 join）。撤销后返回 null。 */
export async function getAccessLink(ref: string, pkgOverride?: string): Promise<AccessLinkRecord | null> {
  const result = await call("GET", pkgOverride, "/access/ref:" + encodeURIComponent(ref));
  if (result.status === 404) return null;
  if (!result.ok) throw new Error(errorCode(result.status, result.json));
  const record = result.json as Partial<AccessLinkRecord> & { ref?: string } | null;
  if (!record) return null;
  return {
    ref: typeof record.ref === "string" ? record.ref : ref,
    until: typeof record.until === "string" ? record.until : null,
    since: typeof record.since === "string" ? record.since : "",
    via: typeof record.via === "string" ? record.via : "",
    state: typeof record.state === "string" ? record.state : "",
  };
}

/** 授权名单统计。 */
export async function getAccessRoster(pkgOverride?: string): Promise<AccessRoster> {
  const result = await call("GET", pkgOverride, "/access");
  if (!result.ok) throw new Error(errorCode(result.status, result.json));
  const record = result.json as { total?: number; ending_soon?: number; waiting?: number; by_source?: Record<string, number> } | null;
  return {
    total: record && typeof record.total === "number" ? record.total : 0,
    endingSoon: record && typeof record.ending_soon === "number" ? record.ending_soon : 0,
    waiting: record && typeof record.waiting === "number" ? record.waiting : 0,
    bySource: (record && record.by_source) || { },
  };
}
