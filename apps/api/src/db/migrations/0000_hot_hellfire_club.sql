CREATE TABLE `audit_events` (
	`id` char(36) NOT NULL,
	`business_id` char(36) NOT NULL,
	`actor_id` char(36),
	`entity_type` varchar(64) NOT NULL,
	`entity_id` char(36) NOT NULL,
	`action` varchar(64) NOT NULL,
	`before_json` json,
	`after_json` json,
	`reason` text,
	`occurred_at` datetime(3) NOT NULL,
	CONSTRAINT `audit_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `business_day_closures` (
	`id` char(36) NOT NULL,
	`business_id` char(36) NOT NULL,
	`location_id` char(36) NOT NULL,
	`business_date` date NOT NULL,
	`closed_by` char(36) NOT NULL,
	`closed_at` datetime(3) NOT NULL,
	CONSTRAINT `business_day_closures_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_closures_location_date` UNIQUE(`location_id`,`business_date`)
);
--> statement-breakpoint
CREATE TABLE `businesses` (
	`id` char(36) NOT NULL,
	`name` varchar(160) NOT NULL,
	`type` varchar(64) NOT NULL DEFAULT 'salon',
	`timezone` varchar(64) NOT NULL DEFAULT 'Asia/Kolkata',
	`currency` char(3) NOT NULL DEFAULT 'INR',
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `businesses_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `employee_service_rates` (
	`id` char(36) NOT NULL,
	`business_id` char(36) NOT NULL,
	`employee_id` char(36) NOT NULL,
	`service_id` char(36) NOT NULL,
	`mode` enum('FIXED','PERCENT') NOT NULL DEFAULT 'FIXED',
	`value` bigint NOT NULL,
	`effective_from` datetime(3) NOT NULL,
	`effective_to` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `employee_service_rates_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `employees` (
	`id` char(36) NOT NULL,
	`business_id` char(36) NOT NULL,
	`location_id` char(36) NOT NULL,
	`membership_id` char(36) NOT NULL,
	`display_name` varchar(120) NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `employees_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_employees_business_id_id` UNIQUE(`business_id`,`id`)
);
--> statement-breakpoint
CREATE TABLE `invitations` (
	`id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`business_id` char(36) NOT NULL,
	`token_hash` char(64) NOT NULL,
	`purpose` enum('INVITE','PASSWORD_RESET') NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`used_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `invitations_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_invitations_token_hash` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `locations` (
	`id` char(36) NOT NULL,
	`business_id` char(36) NOT NULL,
	`name` varchar(160) NOT NULL,
	`slug` varchar(120) NOT NULL,
	`public_enabled` boolean NOT NULL DEFAULT true,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `locations_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_locations_slug` UNIQUE(`slug`),
	CONSTRAINT `uq_locations_business_id_id` UNIQUE(`business_id`,`id`)
);
--> statement-breakpoint
CREATE TABLE `memberships` (
	`id` char(36) NOT NULL,
	`business_id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`role` enum('OWNER_ADMIN','EMPLOYEE') NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `memberships_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_memberships_business_user` UNIQUE(`business_id`,`user_id`),
	CONSTRAINT `uq_memberships_business_id_id` UNIQUE(`business_id`,`id`)
);
--> statement-breakpoint
CREATE TABLE `service_entries` (
	`id` char(36) NOT NULL,
	`business_id` char(36) NOT NULL,
	`location_id` char(36) NOT NULL,
	`employee_id` char(36) NOT NULL,
	`service_id` char(36) NOT NULL,
	`completed_at` datetime(3) NOT NULL,
	`business_date` date NOT NULL,
	`quantity` int NOT NULL DEFAULT 1,
	`unit_price_snapshot_paise` bigint NOT NULL,
	`rate_mode_snapshot` enum('FIXED','PERCENT') NOT NULL,
	`rate_value_snapshot` bigint NOT NULL,
	`unit_earning_snapshot_paise` bigint NOT NULL,
	`total_revenue_paise` bigint NOT NULL,
	`total_earning_paise` bigint NOT NULL,
	`status` enum('ACTIVE','VOIDED') NOT NULL DEFAULT 'ACTIVE',
	`note` varchar(240),
	`idempotency_key` varchar(128) NOT NULL,
	`version` int NOT NULL DEFAULT 1,
	`created_by` char(36) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `service_entries_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_entries_idempotency` UNIQUE(`business_id`,`created_by`,`idempotency_key`)
);
--> statement-breakpoint
CREATE TABLE `services` (
	`id` char(36) NOT NULL,
	`business_id` char(36) NOT NULL,
	`name` varchar(140) NOT NULL,
	`category` varchar(64) NOT NULL DEFAULT 'General',
	`default_price_paise` bigint NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`version` int NOT NULL DEFAULT 1,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `services_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_services_business_id_id` UNIQUE(`business_id`,`id`)
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id_hash` char(64) NOT NULL,
	`user_id` char(36) NOT NULL,
	`active_business_id` char(36) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`revoked_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `sessions_id_hash` PRIMARY KEY(`id_hash`)
);
--> statement-breakpoint
CREATE TABLE `traffic_events` (
	`id` char(36) NOT NULL,
	`business_id` char(36) NOT NULL,
	`location_id` char(36) NOT NULL,
	`version` int NOT NULL,
	`safe_snapshot_json` json NOT NULL,
	`changed_at` datetime(3) NOT NULL,
	`published_at` datetime(3),
	CONSTRAINT `traffic_events_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_traffic_events_location_version` UNIQUE(`location_id`,`version`)
);
--> statement-breakpoint
CREATE TABLE `traffic_resources` (
	`id` char(36) NOT NULL,
	`business_id` char(36) NOT NULL,
	`location_id` char(36) NOT NULL,
	`resource_type` varchar(48) NOT NULL DEFAULT 'staff',
	`internal_label` varchar(120) NOT NULL,
	`employee_id` char(36),
	`active` boolean NOT NULL DEFAULT true,
	`status` enum('AVAILABLE','BUSY','ON_BREAK','OFF_DUTY') NOT NULL DEFAULT 'AVAILABLE',
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `traffic_resources_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `traffic_settings` (
	`id` char(36) NOT NULL,
	`business_id` char(36) NOT NULL,
	`location_id` char(36) NOT NULL,
	`resource_singular` varchar(48) NOT NULL DEFAULT 'Stylist',
	`resource_plural` varchar(48) NOT NULL DEFAULT 'Stylists',
	`stale_after_minutes` int NOT NULL DEFAULT 30,
	`threshold_settings` json,
	CONSTRAINT `traffic_settings_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_traffic_settings_location` UNIQUE(`location_id`)
);
--> statement-breakpoint
CREATE TABLE `traffic_state` (
	`id` char(36) NOT NULL,
	`business_id` char(36) NOT NULL,
	`location_id` char(36) NOT NULL,
	`is_open` boolean NOT NULL DEFAULT false,
	`crowd_level` enum('CLOSED','QUIET','MODERATE','BUSY','FULL','UNKNOWN') NOT NULL DEFAULT 'CLOSED',
	`waiting_count` int,
	`wait_min` int,
	`wait_max` int,
	`updated_at` datetime(3) NOT NULL,
	`updated_by` char(36),
	`version` int NOT NULL DEFAULT 1,
	CONSTRAINT `traffic_state_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_traffic_state_location` UNIQUE(`location_id`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` char(36) NOT NULL,
	`identifier` varchar(190) NOT NULL,
	`display_name` varchar(120) NOT NULL,
	`password_hash` varchar(255) NOT NULL,
	`failed_login_count` int NOT NULL DEFAULT 0,
	`locked_until` datetime(3),
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_users_identifier` UNIQUE(`identifier`)
);
--> statement-breakpoint
ALTER TABLE `audit_events` ADD CONSTRAINT `audit_events_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `audit_events` ADD CONSTRAINT `audit_events_actor_id_users_id_fk` FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `business_day_closures` ADD CONSTRAINT `business_day_closures_closed_by_users_id_fk` FOREIGN KEY (`closed_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `business_day_closures` ADD CONSTRAINT `fk_closures_location_tenant` FOREIGN KEY (`business_id`,`location_id`) REFERENCES `locations`(`business_id`,`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `employee_service_rates` ADD CONSTRAINT `fk_rates_employee_tenant` FOREIGN KEY (`business_id`,`employee_id`) REFERENCES `employees`(`business_id`,`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `employee_service_rates` ADD CONSTRAINT `fk_rates_service_tenant` FOREIGN KEY (`business_id`,`service_id`) REFERENCES `services`(`business_id`,`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `employees` ADD CONSTRAINT `fk_employees_location_tenant` FOREIGN KEY (`business_id`,`location_id`) REFERENCES `locations`(`business_id`,`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `employees` ADD CONSTRAINT `fk_employees_membership_tenant` FOREIGN KEY (`business_id`,`membership_id`) REFERENCES `memberships`(`business_id`,`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invitations` ADD CONSTRAINT `invitations_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invitations` ADD CONSTRAINT `invitations_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `locations` ADD CONSTRAINT `locations_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `service_entries` ADD CONSTRAINT `service_entries_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `service_entries` ADD CONSTRAINT `fk_entries_location_tenant` FOREIGN KEY (`business_id`,`location_id`) REFERENCES `locations`(`business_id`,`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `service_entries` ADD CONSTRAINT `fk_entries_employee_tenant` FOREIGN KEY (`business_id`,`employee_id`) REFERENCES `employees`(`business_id`,`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `service_entries` ADD CONSTRAINT `fk_entries_service_tenant` FOREIGN KEY (`business_id`,`service_id`) REFERENCES `services`(`business_id`,`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `services` ADD CONSTRAINT `services_business_id_businesses_id_fk` FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_active_business_id_businesses_id_fk` FOREIGN KEY (`active_business_id`) REFERENCES `businesses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `traffic_events` ADD CONSTRAINT `fk_traffic_events_location_tenant` FOREIGN KEY (`business_id`,`location_id`) REFERENCES `locations`(`business_id`,`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `traffic_resources` ADD CONSTRAINT `fk_traffic_resources_location_tenant` FOREIGN KEY (`business_id`,`location_id`) REFERENCES `locations`(`business_id`,`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `traffic_settings` ADD CONSTRAINT `fk_traffic_settings_location_tenant` FOREIGN KEY (`business_id`,`location_id`) REFERENCES `locations`(`business_id`,`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `traffic_state` ADD CONSTRAINT `traffic_state_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `traffic_state` ADD CONSTRAINT `fk_traffic_state_location_tenant` FOREIGN KEY (`business_id`,`location_id`) REFERENCES `locations`(`business_id`,`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_audit_business_entity` ON `audit_events` (`business_id`,`entity_type`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `idx_closures_business` ON `business_day_closures` (`business_id`,`business_date`);--> statement-breakpoint
CREATE INDEX `idx_rates_lookup` ON `employee_service_rates` (`business_id`,`employee_id`,`service_id`,`effective_from`);--> statement-breakpoint
CREATE INDEX `idx_invitations_business_user` ON `invitations` (`business_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `idx_locations_business` ON `locations` (`business_id`);--> statement-breakpoint
CREATE INDEX `idx_entries_daily_scope` ON `service_entries` (`business_id`,`location_id`,`business_date`,`employee_id`);--> statement-breakpoint
CREATE INDEX `idx_services_business_active` ON `services` (`business_id`,`active`);--> statement-breakpoint
CREATE INDEX `idx_sessions_user` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_sessions_expires` ON `sessions` (`expires_at`);--> statement-breakpoint
CREATE INDEX `idx_traffic_events_outbox` ON `traffic_events` (`published_at`,`location_id`,`version`);--> statement-breakpoint
CREATE INDEX `idx_traffic_resources_location` ON `traffic_resources` (`business_id`,`location_id`,`active`);