-- TradeTrail MySQL 8.4 初始表结构，对应 Flyway V1 至 V4。
-- 在空业务数据库中执行。演示数据见 02-demo-data.sql。
SET NAMES utf8mb4;

CREATE TABLE `product` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `name` varchar(120) NOT NULL,
  `description` varchar(1000) NOT NULL,
  `price_cents` bigint NOT NULL,
  `published` tinyint(1) NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `stock` (
  `product_id` bigint NOT NULL,
  `available` int NOT NULL,
  `reserved` int NOT NULL DEFAULT '0',
  `sold` int NOT NULL DEFAULT '0',
  `version` int NOT NULL DEFAULT '0',
  PRIMARY KEY (`product_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `stock_adjustment` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `product_id` bigint NOT NULL,
  `delta` int NOT NULL,
  `reason` varchar(300) NOT NULL,
  `operator_name` varchar(80) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `cart_item` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `customer` varchar(80) NOT NULL,
  `product_id` bigint NOT NULL,
  `quantity` int NOT NULL,
  `selected` tinyint(1) NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_cart_product` (`customer`,`product_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `sales_order` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `customer` varchar(80) NOT NULL,
  `product_id` bigint NOT NULL,
  `quantity` int NOT NULL,
  `unit_price_cents` bigint NOT NULL,
  `total_cents` bigint NOT NULL,
  `status` varchar(40) NOT NULL,
  `request_id` varchar(100) NOT NULL,
  `tracking_no` varchar(100) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `version` bigint NOT NULL DEFAULT '0',
  `fulfillment_hold` tinyint(1) NOT NULL DEFAULT '0',
  `address` varchar(500) NOT NULL DEFAULT '历史订单未记录地址',
  `pay_deadline` timestamp NULL DEFAULT NULL,
  `completed_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_order_request` (`customer`,`request_id`),
  KEY `ix_order_deadline` (`status`,`pay_deadline`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `order_item` (
  `order_id` bigint NOT NULL,
  `product_id` bigint NOT NULL,
  `product_name` varchar(120) NOT NULL,
  `quantity` int NOT NULL,
  `unit_price_cents` bigint NOT NULL,
  PRIMARY KEY (`order_id`,`product_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `inventory_reservation` (
  `order_id` bigint NOT NULL,
  `product_id` bigint NOT NULL,
  `quantity` int NOT NULL,
  `state` varchar(30) NOT NULL,
  PRIMARY KEY (`order_id`,`product_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `stock_ledger` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `order_id` bigint NOT NULL,
  `product_id` bigint NOT NULL,
  `quantity` int NOT NULL,
  `action` varchar(40) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_stock_action` (`order_id`,`product_id`,`action`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `order_status_log` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `order_id` bigint NOT NULL,
  `from_status` varchar(40) DEFAULT NULL,
  `to_status` varchar(40) NOT NULL,
  `event` varchar(60) NOT NULL,
  `actor` varchar(80) NOT NULL,
  `command_id` varchar(100) NOT NULL,
  `trace_id` varchar(100) NOT NULL,
  `occurred_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `payment_attempt` (
  `id` varchar(64) NOT NULL,
  `order_id` bigint NOT NULL,
  `channel` varchar(30) NOT NULL,
  `amount_cents` bigint NOT NULL,
  `status` varchar(30) NOT NULL,
  `provider_status` varchar(30) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `order_id` (`order_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `refund_attempt` (
  `id` varchar(64) NOT NULL,
  `payment_id` varchar(64) NOT NULL,
  `order_id` bigint NOT NULL,
  `case_id` bigint DEFAULT NULL,
  `amount_cents` bigint NOT NULL,
  `status` varchar(30) NOT NULL,
  `reason` varchar(40) NOT NULL,
  `attempts` int NOT NULL DEFAULT '0',
  `last_error` varchar(500) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `payment_id` (`payment_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `shipment` (
  `order_id` bigint NOT NULL,
  `carrier` varchar(30) NOT NULL,
  `tracking_no` varchar(100) NOT NULL,
  `status` varchar(30) NOT NULL DEFAULT 'CREATED',
  `progress` int NOT NULL DEFAULT '0',
  `last_occurred_at` timestamp(6) NULL DEFAULT NULL,
  `delivered_at` timestamp(6) NULL DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`order_id`),
  UNIQUE KEY `tracking_no` (`tracking_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `tracking_event` (
  `event_id` varchar(100) NOT NULL,
  `tracking_no` varchar(100) NOT NULL,
  `status` varchar(40) NOT NULL,
  `location` varchar(120) NOT NULL,
  `occurred_at` timestamp(6) NOT NULL,
  `received_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`event_id`),
  KEY `ix_tracking_timeline` (`tracking_no`,`occurred_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `after_sale_case` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `order_id` bigint NOT NULL,
  `customer` varchar(80) NOT NULL,
  `reason` varchar(500) NOT NULL,
  `status` varchar(40) NOT NULL,
  `decision_reason` varchar(500) DEFAULT NULL,
  `restocked` tinyint(1) NOT NULL DEFAULT '0',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_after_sale_order` (`order_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `after_sale_action` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `case_id` bigint NOT NULL,
  `action` varchar(40) NOT NULL,
  `actor` varchar(80) NOT NULL,
  `reason` varchar(500) DEFAULT NULL,
  `occurred_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `idempotency_record` (
  `command_key` varchar(240) NOT NULL,
  `fingerprint` varchar(64) NOT NULL,
  `response_status` int DEFAULT NULL,
  `response_body` text,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`command_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 结构完整创建后才加上标记，供 Flyway 接管。
ALTER TABLE product COMMENT = 'TradeTrail Docker schema V4';
