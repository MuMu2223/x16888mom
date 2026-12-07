#!/usr/bin/env node
// OpenMarket access-links 自检（本地 node 侧）
// node scripts/openmarket-selftest.mjs
// OPENMARKET_KEY=xxx node scripts/openmarket-selftest.mjs
// node scripts/openmarket-selftest.mjs --pkg @mu_dingx/mu-e8fw
// 只打 API，不写文件、不改数据库。

import { readFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";

const BASE = "https://registry.openmarket.xyz";
const args = process.argv.slice(2);

function argOf(name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

function fromDevVars(name) {
  if (!existsSync(".dev.vars")) return "";
  const lines = readFileSync(".dev.vars", "utf8").split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(new RegExp("^\\s*" + name + "\\s*=\\s*(.+)$"));
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  }
  return "";
}

function loadKey() {
  if (process.env.OPENMARKET_KEY) return process.env.OPENMARKET_KEY.trim();
  return fromDevVars("OPENMARKET_KEY");
}

const KEY = loadKey();
const PKG = argOf("--pkg", process.env.OPENMARKET_PKG || fromDevVars("OPENMARKET_PKG") || "@mu_dingx/mu-e81w");
const REF = argOf("--ref", "selftest_" + randomBytes(4).toString("hex"));
const UNTIL = argOf("--until", "2027-01-31T00:00:00Z");
const results = [];

function log(step, ok, detail) {
  results.push({ step: step, ok: ok });
  const tag = ok === true ? "PASS" : ok === false ? "FAIL" : "INFO";
  console.log(tag + "  " + step + (detail ? "  :: " + detail : ""));
}

async function call(method, path, body, token) {
  const useToken = token === undefined ? KEY : token;
  const headers = { };
  if (useToken) headers.Authorization = "Bearer " + useToken;
  if (body) headers["Content-Type"] = "application/json";
  const started = Date.now();
  const res = await fetch(BASE + path, {
    method: method,
    headers: headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { json = null; }
  return { status: res.status, json: json, text: text.slice(0, 400), ms: Date.now() - started };
}

const linkPath = "/v1/packages/" + PKG + "/access/links/batch";

function refPath(ref) {
  return "/v1/packages/" + PKG + "/access/ref:" + encodeURIComponent(ref);
}

function body1() {
  return { links: [ { ref: REF, until: UNTIL } ] };
}

console.log("package = " + PKG);
console.log("ref     = " + REF);
console.log("key     = " + (KEY ? KEY.slice(0, 4) + "..." + KEY.slice(-4) + " (" + KEY.length + " chars)" : "MISSING"));
console.log("");

if (!KEY) {
  log("0. 读取 OPENMARKET_KEY", false, "没有 key：请写进 .dev.vars 或导出环境变量");
  process.exit(1);
}

const auth = await call("POST", linkPath, { links: [] });
const authCode = auth.json && auth.json.error ? auth.json.error.code : "";
log("1. 鉴权 + 包路径可达", auth.status === 200, "HTTP " + auth.status + " " + authCode + " " + auth.ms + "ms");
if (auth.status === 401) {
  console.log("   -> key 无效、未激活或已过期");
  process.exit(1);
}
if (authCode === "insufficient_scope") {
  console.log("   -> key 有效，但属于别的 Indicator。这个 key 只能操作它自己的包，当前填的是 " + PKG);
  process.exit(1);
}
if (auth.status === 404) {
  console.log("   -> 包路径不对，核对 dashboard 上的 package id 是否 " + PKG);
  process.exit(1);
}

const created = await call("POST", linkPath, body1());
const first = created.json && created.json.links ? created.json.links[0] : null;
log("2. 创建链接", created.status === 200 && !!first && !!first.url, "HTTP " + created.status + " url=" + (first && first.url ? first.url : created.text));

const again1 = await call("POST", linkPath, body1());
const second = again1.json && again1.json.links ? again1.json.links[0] : null;
const same = !!second && !!second.url && !!first && second.url === first.url;
log("3. 幂等（同 ref 二次创建）", same, same ? "URL 一致，可安全重试" : "URL 不一致 -> " + (second && second.url ? second.url : again1.text));

const revoked = await call("DELETE", refPath(REF));
log("4. 撤销链接", revoked.status >= 200 && revoked.status < 300, "HTTP " + revoked.status + " " + revoked.text);

const revoked2 = await call("DELETE", refPath(REF));
log("5. 重复撤销（幂等删除语义）", null, "HTTP " + revoked2.status + " " + revoked2.text);

if (first && first.url) {
  let detail = "";
  try {
    const res = await fetch(first.url, { redirect: "manual", signal: AbortSignal.timeout(15000) });
    detail = "HTTP " + res.status;
  } catch (e) {
    detail = "ERR " + e.message;
  }
  log("6. 撤销后访问邀请地址", null, detail);
}

const rebuilt = await call("POST", linkPath, body1());
const third = rebuilt.json && rebuilt.json.links ? rebuilt.json.links[0] : null;
log("7. 撤销后重建同 ref", rebuilt.status === 200 && !!third && !!third.url, "HTTP " + rebuilt.status + " url=" + (third && third.url ? third.url : rebuilt.text));

console.log("");
const failed = results.filter(function (r) { return r.ok === false; });
console.log("合计 " + results.length + " 项，FAIL " + failed.length + " 项");
if (failed.length) console.log("失败项：" + failed.map(function (r) { return r.step; }).join(" / "));
process.exit(failed.length ? 2 : 0);
