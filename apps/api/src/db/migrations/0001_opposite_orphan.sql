CREATE TABLE `products` (
	`id` char(36) NOT NULL,
	`business_id` char(36) NOT NULL,
	`location_id` char(36) NOT NULL,
	`name` varchar(140) NOT NULL,
	`slug` varchar(140) NOT NULL,
	`category` varchar(64) NOT NULL DEFAULT 'Hair Care',
	`brand` varchar(80),
	`description` text,
	`image_url` varchar(255),
	`price_paise` bigint NOT NULL,
	`available_qty` int NOT NULL DEFAULT 0,
	`reserved_qty` int NOT NULL DEFAULT 0,
	`active` boolean NOT NULL DEFAULT true,
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `products_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_products_business_id_id` UNIQUE(`business_id`,`id`),
	CONSTRAINT `uq_products_location_slug` UNIQUE(`location_id`,`slug`)
);
--> statement-breakpoint
ALTER TABLE `locations` ADD `city` varchar(80);--> statement-breakpoint
ALTER TABLE `locations` ADD `area_name` varchar(120);--> statement-breakpoint
ALTER TABLE `locations` ADD `pincode` varchar(12);--> statement-breakpoint
ALTER TABLE `locations` ADD `address_line` varchar(240);--> statement-breakpoint
ALTER TABLE `locations` ADD `latitude` decimal(9,6);--> statement-breakpoint
ALTER TABLE `locations` ADD `longitude` decimal(9,6);--> statement-breakpoint
ALTER TABLE `products` ADD CONSTRAINT `fk_products_location_tenant` FOREIGN KEY (`business_id`,`location_id`) REFERENCES `locations`(`business_id`,`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_products_business_loc_active` ON `products` (`business_id`,`location_id`,`active`);--> statement-breakpoint
CREATE INDEX `idx_products_active_category` ON `products` (`active`,`category`);--> statement-breakpoint
CREATE INDEX `idx_locations_pincode` ON `locations` (`pincode`);--> statement-breakpoint
CREATE INDEX `idx_locations_city_area` ON `locations` (`city`,`area_name`);