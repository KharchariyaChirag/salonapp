CREATE TABLE `pickup_order_items` (
	`id` char(36) NOT NULL,
	`order_id` char(36) NOT NULL,
	`business_id` char(36) NOT NULL,
	`product_id` char(36) NOT NULL,
	`product_name_snapshot` varchar(140) NOT NULL,
	`unit_price_snapshot_paise` bigint NOT NULL,
	`quantity` int NOT NULL,
	`line_total_paise` bigint NOT NULL,
	CONSTRAINT `pickup_order_items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `pickup_orders` (
	`id` char(36) NOT NULL,
	`business_id` char(36) NOT NULL,
	`location_id` char(36) NOT NULL,
	`order_code` varchar(16) NOT NULL,
	`customer_name` varchar(120) NOT NULL,
	`customer_phone` varchar(20) NOT NULL,
	`pickup_slot_label` varchar(64) NOT NULL DEFAULT 'Today',
	`payment_method` enum('PAY_AT_SHOP') NOT NULL DEFAULT 'PAY_AT_SHOP',
	`fulfillment_type` enum('SHOP_PICKUP') NOT NULL DEFAULT 'SHOP_PICKUP',
	`status` enum('CONFIRMED','READY','PICKED_UP','CANCELLED','EXPIRED') NOT NULL DEFAULT 'CONFIRMED',
	`total_paise` bigint NOT NULL,
	`request_fingerprint` char(64) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`idempotency_key` varchar(128) NOT NULL,
	`cancel_reason` varchar(240),
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `pickup_orders_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_pickup_orders_business_id_id` UNIQUE(`business_id`,`id`),
	CONSTRAINT `uq_pickup_orders_code` UNIQUE(`order_code`),
	CONSTRAINT `uq_pickup_orders_idempotency` UNIQUE(`location_id`,`idempotency_key`)
);
--> statement-breakpoint
ALTER TABLE `pickup_order_items` ADD CONSTRAINT `fk_pickup_items_order_tenant` FOREIGN KEY (`business_id`,`order_id`) REFERENCES `pickup_orders`(`business_id`,`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pickup_order_items` ADD CONSTRAINT `fk_pickup_items_product_tenant` FOREIGN KEY (`business_id`,`product_id`) REFERENCES `products`(`business_id`,`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pickup_orders` ADD CONSTRAINT `fk_pickup_orders_location_tenant` FOREIGN KEY (`business_id`,`location_id`) REFERENCES `locations`(`business_id`,`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_pickup_items_order` ON `pickup_order_items` (`order_id`);--> statement-breakpoint
CREATE INDEX `idx_pickup_orders_admin_queue` ON `pickup_orders` (`business_id`,`location_id`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_pickup_orders_expires` ON `pickup_orders` (`status`,`expires_at`);