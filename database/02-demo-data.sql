-- 本地演示商品。价格单位为分，库存与商品使用同一编号。
SET NAMES utf8mb4;
START TRANSACTION;

INSERT INTO product (id, name, description, price_cents, published) VALUES
    (1, '便携水杯', '随身使用的 500 毫升水杯。', 1990, TRUE),
    (2, '方格笔记本', '适合课堂记录的 A5 方格本。', 1290, TRUE),
    (3, '帆布手提袋', '原色帆布手提袋。', 2590, TRUE),
    (4, '桌面收纳盒', '用于整理文具和小件物品。', 3290, FALSE);

INSERT INTO stock (product_id, available) VALUES
    (1, 20), (2, 30), (3, 15), (4, 10);

INSERT INTO stock_adjustment (product_id, delta, reason, operator_name) VALUES
    (1, 20, '初始化演示库存', 'SYSTEM'),
    (2, 30, '初始化演示库存', 'SYSTEM'),
    (3, 15, '初始化演示库存', 'SYSTEM'),
    (4, 10, '初始化演示库存', 'SYSTEM');

COMMIT;
