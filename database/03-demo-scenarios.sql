-- 三端展示数据。与已有业务数据隔离，整批导入一次。
SET NAMES utf8mb4;
SET time_zone = '+00:00';

CREATE TEMPORARY TABLE demo_product (
    code CHAR(3) PRIMARY KEY, name VARCHAR(120), description VARCHAR(1000),
    price_cents INT, initial_stock INT, published BOOLEAN, product_id BIGINT
);
INSERT INTO demo_product (code, name, description, price_cents, initial_stock, published) VALUES
    ('P01', '牛皮纸文件夹', 'A4 文件夹，适合收纳讲义和作业。', 890, 30, TRUE),
    ('P02', '透明中性笔套装', '六支装，黑色 0.5 毫米笔芯。', 1590, 36, TRUE),
    ('P03', '磁吸白板周计划', '可擦写周计划板，附一支白板笔。', 3290, 18, TRUE),
    ('P04', '折叠手机支架', '可调节角度，适合桌面使用。', 2490, 25, TRUE),
    ('P05', '防泼水电脑内胆包', '适用于 13 英寸笔记本电脑。', 5590, 14, TRUE),
    ('P06', '硅胶理线夹', '四枚装，用于整理桌面线材。', 990, 42, TRUE),
    ('P07', '网格拉链文具袋', '可收纳文具与便签。', 1390, 28, TRUE),
    ('P08', '轻量折叠雨伞', '晴雨两用，便于随身携带。', 3990, 19, TRUE),
    ('P09', '便携餐具三件套', '内含筷子、勺子和收纳盒。', 2290, 17, TRUE),
    ('P10', '旅行收纳袋', '双层布面，适合收纳充电配件。', 2090, 13, TRUE),
    ('P11', '书桌线材收纳盒', '待上架样品，用于展示商家商品筛选。', 3590, 8, FALSE),
    ('P12', '迷你夹灯', '待上架样品，三档亮度可选。', 4590, 6, FALSE);

CREATE TEMPORARY TABLE demo_order (
    code CHAR(3) PRIMARY KEY, product_code CHAR(3), quantity INT,
    order_status VARCHAR(40), shipment_status VARCHAR(30), progress INT,
    address VARCHAR(500), has_after_sale BOOLEAN, order_id BIGINT
);
INSERT INTO demo_order
    (code, product_code, quantity, order_status, shipment_status, progress, address, has_after_sale)
VALUES
    ('O01', 'P01', 2, 'AWAITING_SHIPMENT', NULL, 0, '演示收件人陈同学，示例园区北门', FALSE),
    ('O02', 'P02', 1, 'SHIPPED', 'CREATED', 0, '演示收件人周同学，示例园区东门', FALSE),
    ('O03', 'P03', 1, 'SHIPPED', 'PICKED_UP', 1, '演示收件人郑同学，示例公寓一号楼', FALSE),
    ('O04', 'P04', 2, 'SHIPPED', 'IN_TRANSIT', 2, '演示收件人林同学，示例公寓二号楼', FALSE),
    ('O05', 'P05', 1, 'SHIPPED', 'OUT_FOR_DELIVERY', 3, '演示收件人吴同学，示例公寓三号楼', FALSE),
    ('O06', 'P06', 3, 'SHIPPED', 'DELIVERED', 4, '演示收件人何同学，示例园区南门', FALSE),
    ('O07', 'P07', 1, 'COMPLETED', 'DELIVERED', 4, '演示收件人许同学，示例驿站一号柜', FALSE),
    ('O08', 'P08', 1, 'COMPLETED', 'DELIVERED', 4, '演示收件人蒋同学，示例驿站二号柜', TRUE);

CREATE TEMPORARY TABLE demo_tracking_step (
    position_no INT PRIMARY KEY, status VARCHAR(40), location VARCHAR(120)
);
INSERT INTO demo_tracking_step VALUES
    (1, 'PICKED_UP', '示例园区揽收点'),
    (2, 'IN_TRANSIT', '示例城市转运中心'),
    (3, 'OUT_FOR_DELIVERY', '示例社区配送站'),
    (4, 'DELIVERED', '示例园区驿站');

START TRANSACTION;
-- 导入标记与数据一起提交，重复运行不会覆盖已有记录。
INSERT IGNORE INTO idempotency_record (command_key, fingerprint)
VALUES ('demo-data:showcase-v1', SHA2('demo-data:showcase-v1', 256));
SET @demo_import = ROW_COUNT();
SET @demo_time = UTC_TIMESTAMP() - INTERVAL 1 DAY;
SET @demo_previous_product_id = (SELECT COALESCE(MAX(id), 0) FROM product);

INSERT INTO product (name, description, price_cents, published)
SELECT name, description, price_cents, published
FROM demo_product WHERE @demo_import = 1 ORDER BY code;

UPDATE demo_product d JOIN product p
    ON p.id > @demo_previous_product_id AND p.name = d.name AND p.description = d.description
SET d.product_id = p.id
WHERE @demo_import = 1;

INSERT INTO stock (product_id, available, sold)
SELECT p.product_id, p.initial_stock - COALESCE(o.quantity, 0), COALESCE(o.quantity, 0)
FROM demo_product p LEFT JOIN demo_order o ON o.product_code = p.code
WHERE @demo_import = 1;

INSERT INTO stock_adjustment (product_id, delta, reason, operator_name)
SELECT product_id, initial_stock, '补充演示库存', 'merchant'
FROM demo_product WHERE @demo_import = 1;

INSERT INTO sales_order
    (customer, product_id, quantity, unit_price_cents, total_cents, status, request_id,
     tracking_no, created_at, address, pay_deadline, completed_at)
SELECT 'customer', p.product_id, o.quantity, p.price_cents, o.quantity * p.price_cents,
    o.order_status, CONCAT('demo-showcase-v1-', o.code),
    IF(o.shipment_status IS NULL, NULL, CONCAT('MOCK-DEMO-', o.code)),
    @demo_time, o.address, @demo_time + INTERVAL 30 MINUTE,
    IF(o.order_status = 'COMPLETED', @demo_time + INTERVAL 5 HOUR, NULL)
FROM demo_order o JOIN demo_product p ON p.code = o.product_code
WHERE @demo_import = 1 ORDER BY o.code;

UPDATE demo_order d JOIN sales_order o
    ON o.customer = 'customer' AND o.request_id = CONCAT('demo-showcase-v1-', d.code)
SET d.order_id = o.id
WHERE @demo_import = 1;

INSERT INTO order_item (order_id, product_id, product_name, quantity, unit_price_cents)
SELECT o.order_id, p.product_id, p.name, o.quantity, p.price_cents
FROM demo_order o JOIN demo_product p ON p.code = o.product_code
WHERE @demo_import = 1;

INSERT INTO inventory_reservation (order_id, product_id, quantity, state)
SELECT o.order_id, p.product_id, o.quantity, 'CONFIRMED'
FROM demo_order o JOIN demo_product p ON p.code = o.product_code
WHERE @demo_import = 1;

INSERT INTO stock_ledger (order_id, product_id, quantity, action)
SELECT o.order_id, p.product_id, o.quantity, a.action
FROM demo_order o JOIN demo_product p ON p.code = o.product_code
CROSS JOIN (SELECT 'RESERVE' AS action UNION ALL SELECT 'CONFIRM') a
WHERE @demo_import = 1;

INSERT INTO payment_attempt (id, order_id, channel, amount_cents, status, provider_status, created_at)
SELECT CONCAT('demo-showcase-v1-', o.code), o.order_id, 'MOCK', o.quantity * p.price_cents,
    'SUCCEEDED', 'SUCCEEDED', @demo_time + INTERVAL 5 MINUTE
FROM demo_order o JOIN demo_product p ON p.code = o.product_code
WHERE @demo_import = 1;

INSERT INTO order_status_log (order_id, from_status, to_status, event, actor, command_id, trace_id, occurred_at)
SELECT o.order_id, e.from_status, e.to_status, e.event, e.actor,
    CONCAT('demo-showcase-v1-', o.code, '-', e.event),
    CONCAT('demo-showcase-v1-', o.code, '-', e.event),
    TIMESTAMPADD(MINUTE, e.elapsed_minutes, @demo_time)
FROM demo_order o
CROSS JOIN (
    SELECT NULL AS from_status, 'PENDING_PAYMENT' AS to_status, 'PLACE_ORDER' AS event,
        'customer' AS actor, 0 AS elapsed_minutes
    UNION ALL SELECT 'PENDING_PAYMENT', 'AWAITING_SHIPMENT', 'PAYMENT_CONFIRMED', 'payment', 5
    UNION ALL SELECT 'AWAITING_SHIPMENT', 'SHIPPED', 'SHIPMENT_ACCEPTED', 'merchant', 15
    UNION ALL SELECT 'SHIPPED', 'COMPLETED', 'BUYER_CONFIRM', 'customer', 300
) e
WHERE @demo_import = 1
    AND (e.elapsed_minutes < 15
        OR (e.elapsed_minutes = 15 AND o.shipment_status IS NOT NULL)
        OR (e.elapsed_minutes = 300 AND o.order_status = 'COMPLETED'));

INSERT INTO shipment (order_id, carrier, tracking_no, status, progress, last_occurred_at, delivered_at, created_at)
SELECT order_id, 'MOCK', CONCAT('MOCK-DEMO-', code), shipment_status, progress,
    IF(progress = 0, NULL, TIMESTAMPADD(HOUR, progress, @demo_time)),
    IF(progress = 4, @demo_time + INTERVAL 4 HOUR, NULL), @demo_time + INTERVAL 15 MINUTE
FROM demo_order WHERE @demo_import = 1 AND shipment_status IS NOT NULL;

INSERT INTO tracking_event (event_id, tracking_no, status, location, occurred_at, received_at)
SELECT CONCAT('demo-showcase-v1-', o.code, '-', s.position_no), CONCAT('MOCK-DEMO-', o.code),
    s.status, s.location, TIMESTAMPADD(HOUR, s.position_no, @demo_time),
    TIMESTAMPADD(HOUR, s.position_no, @demo_time)
FROM demo_order o JOIN demo_tracking_step s ON s.position_no <= o.progress
WHERE @demo_import = 1;

INSERT INTO after_sale_case (order_id, customer, reason, status, created_at)
SELECT order_id, 'customer', '演示售后：商品规格不合适，申请退款。', 'APPLIED',
    @demo_time + INTERVAL 6 HOUR
FROM demo_order WHERE @demo_import = 1 AND has_after_sale;

INSERT INTO after_sale_action (case_id, action, actor, reason, occurred_at)
SELECT c.id, 'APPLIED', 'customer', c.reason, c.created_at
FROM after_sale_case c JOIN demo_order o ON o.order_id = c.order_id
WHERE @demo_import = 1 AND o.has_after_sale;

COMMIT;
