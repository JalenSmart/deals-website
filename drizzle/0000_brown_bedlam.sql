CREATE TABLE `price_deals` (
	`id` text PRIMARY KEY NOT NULL,
	`data` text NOT NULL,
	`first_seen` text NOT NULL,
	`last_seen` text NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `price_deals_expiry` ON `price_deals` (`expires_at`);--> statement-breakpoint
CREATE TABLE `price_limits` (
	`key` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `price_locks` (
	`name` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`until` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `price_records` (
	`key` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL,
	`expires_at` integer
);
--> statement-breakpoint
CREATE INDEX `price_records_kind` ON `price_records` (`kind`);