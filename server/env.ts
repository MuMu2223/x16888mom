import { env as cloudflareEnv } from "cloudflare:workers";

type AppEnv = typeof cloudflareEnv & {
  ADMIN_PATH?: string;

  /** 旧的单包密钥，仅对它自己的包生效 */
  OPENMARKET_KEY?: string;
  /** 多包密钥映射（推荐）：JSON {"@scope/a":"omk_xxx"} */
  OPENMARKET_KEYS?: string;
  /** OpenMarket 包 id，如 @mu_dingx/mu-e81w */
  OPENMARKET_PKG?: string;

  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
};

export const env = cloudflareEnv as AppEnv;
