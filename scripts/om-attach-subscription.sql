-- OpenMarket 授权链接：挂到商品订阅 SKU 上
-- 用法见文件末尾。执行前务必先跑「0. 备份」并把输出存盘。
--
-- 关键约束（源码 server/order/service.ts:133）：
--   FIXED_CARD 只允许 quantity = 1，所以 minBuy / maxBuy 必须都是 1，
--   否则下单会直接 PRODUCT_QUANTITY_INVALID。

-- ─────────────────────────────────────────────
-- 0. 备份：把现有商品与 SKU 全量导出（先存盘再改）
-- ─────────────────────────────────────────────
-- npx wrangler d1 execute DB --remote --json --command \
--   "SELECT p.id productId,p.name productName,s.id skuId,s.name skuName,s.deliveryType,s.fixedDeliveryContent,s.price,s.minBuy,s.maxBuy,s.status FROM productV2 p JOIN productSku s ON s.productId=p.id ORDER BY p.id,s.sort" \
--   > ~/x16888mom-backups/sku-before-openmarket.json

-- ─────────────────────────────────────────────
-- 1. 看清有哪些商品和 SKU（只读）
-- ─────────────────────────────────────────────
SELECT p.id        AS productId,
       p.name      AS productName,
       s.id        AS skuId,
       s.name      AS skuName,
       s.price     AS priceMinor,
       s.deliveryType,
       s.minBuy,
       s.maxBuy,
       s.status,
       substr(coalesce(s.fixedDeliveryContent, ''), 1, 60) AS fixedContentPreview
FROM productV2 p
JOIN productSku s ON s.productId = p.id
ORDER BY p.id, s.sort;

-- ─────────────────────────────────────────────
-- 2. 挂到指定 SKU（把 :SKU_ID 换成上一步查到的 id）
-- ─────────────────────────────────────────────
-- UPDATE productSku
-- SET deliveryType        = 'FIXED_CARD',
--     fixedDeliveryContent = 'openmarket:@mu_dingx/mu-e81w',
--     minBuy               = 1,
--     maxBuy               = 1,
--     updatedAt            = CAST(strftime('%s','now') AS INTEGER) * 1000
-- WHERE id = :SKU_ID;

-- ─────────────────────────────────────────────
-- 3. 回滚单个 SKU（把备份里的值填回去）
-- ─────────────────────────────────────────────
-- UPDATE productSku
-- SET deliveryType = :OLD_DELIVERY_TYPE,
--     fixedDeliveryContent = :OLD_CONTENT,
--     minBuy = :OLD_MIN_BUY,
--     maxBuy = :OLD_MAX_BUY,
--     updatedAt = CAST(strftime('%s','now') AS INTEGER) * 1000
-- WHERE id = :SKU_ID;

-- ─────────────────────────────────────────────
-- 4. 验证：确认改完的状态
-- ─────────────────────────────────────────────
-- SELECT id, name, deliveryType, fixedDeliveryContent, minBuy, maxBuy
-- FROM productSku WHERE id = :SKU_ID;
