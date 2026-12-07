// 订单 → OpenMarket 授权链接的撤销入口。
// admin 手动撤销与支付回调（退款）共用，保证两处行为一致。
import { createDrizzleDb } from "@/database/drizzle";
import { order } from "@/database/drizzle/schema";
import { eq } from "drizzle-orm";
import { packageFromSkuContent, revokeAccessLink } from "./openmarket";

export type OrderAccessRevokeResult = {
  /** 订单是否存在 */
  found: boolean;
  /** 订单是否挂着 OpenMarket 授权链接 */
  isAccessLink: boolean;
  /** 包 id，非授权链接订单为 null */
  packageId: string | null;
  /** 撤销后链接是否已不存在（已存在则撤销成功；本就不存在也返回 true） */
  revoked: boolean;
};

/**
 * 按订单号撤销授权链接。ref 就是 orderNo，与交付时一致。
 * 不抛错表示调用方可以安全重放：撤销接口本身幂等（204）。
 */
export async function revokeOrderAccessLink(database: D1Database, orderNo: string): Promise<OrderAccessRevokeResult> {
  const db = createDrizzleDb(database);
  const [record] = await db
    .select({ id: order.id, orderNo: order.orderNo, fixedDeliveryContent: order.fixedDeliveryContentSnapshot })
    .from(order)
    .where(eq(order.orderNo, orderNo))
    .limit(1);
  if (!record) return { found: false, isAccessLink: false, packageId: null, revoked: false };
  const pkg = packageFromSkuContent(record.fixedDeliveryContent);
  if (!pkg) return { found: true, isAccessLink: false, packageId: null, revoked: false };
  const result = await revokeAccessLink(record.orderNo, pkg);
  return { found: true, isAccessLink: true, packageId: pkg, revoked: result.revoked };
}
