CREATE TABLE `price_local_heads` (
	`identity_key` text PRIMARY KEY NOT NULL,
	`report_id` text,
	`revision` integer DEFAULT 0 NOT NULL,
	`observed_at` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "price_local_heads_revision" CHECK("price_local_heads"."revision">=0)
);
--> statement-breakpoint
CREATE TABLE `price_local_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`fingerprint` text NOT NULL,
	`identity_key` text NOT NULL,
	`public_json` text NOT NULL,
	`evidence_note` text NOT NULL,
	`zip` text NOT NULL,
	`retailer_id` text NOT NULL,
	`state` text DEFAULT 'pending' NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`last_transaction` text,
	`observed_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`reviewed_at` integer,
	CONSTRAINT "price_local_reports_state" CHECK("price_local_reports"."state" IN ('pending','approved','rejected','withdrawn')),
	CONSTRAINT "price_local_reports_json" CHECK(json_valid("price_local_reports"."public_json")),
	CONSTRAINT "price_local_reports_revision" CHECK("price_local_reports"."revision">=1),
	CONSTRAINT "price_local_reports_lifetime" CHECK("price_local_reports"."observed_at">=0 AND "price_local_reports"."observed_at"<="price_local_reports"."created_at" AND "price_local_reports"."expires_at">"price_local_reports"."observed_at" AND "price_local_reports"."expires_at"<="price_local_reports"."observed_at"+21600000)
);
--> statement-breakpoint
CREATE INDEX `price_local_reports_public` ON `price_local_reports` (`zip`,`state`,`observed_at`,`id`);--> statement-breakpoint
CREATE INDEX `price_local_reports_review` ON `price_local_reports` (`state`,`created_at`,`id`);--> statement-breakpoint
CREATE TABLE `price_local_reviews` (
	`request_id` text PRIMARY KEY NOT NULL,
	`fingerprint` text NOT NULL,
	`report_id` text NOT NULL,
	`revision` integer NOT NULL,
	`decision` text NOT NULL,
	`reason` text NOT NULL,
	`reviewed_at` integer NOT NULL,
	`result_json` text NOT NULL,
	CONSTRAINT "price_local_reviews_decision" CHECK("price_local_reviews"."decision" IN ('approve','reject','withdraw')),
	CONSTRAINT "price_local_reviews_json" CHECK(json_valid("price_local_reviews"."result_json"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `price_local_reviews_report_revision` ON `price_local_reviews` (`report_id`,`revision`);