import { env as cloudflareEnv } from "cloudflare:workers";

type AppEnv = typeof cloudflareEnv & {
  ADMIN_PATH?: string;

  /** OpenMarket 包级密钥，只能用 wrangler secret put 设置 */
  OPENMARKET_KEY?: string;
  /** OpenMarket 包 id，如 @mu_dingx/mu-e81w */
  OPENMARKET_PKG?: string;

  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
};

export const env = cloudflareEnv as AppEnv;
