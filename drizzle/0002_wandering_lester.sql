CREATE TABLE `price_products` (
	`row_id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`listing_key` text NOT NULL,
	`source` text NOT NULL,
	`retailer_id` text NOT NULL,
	`item_id` text NOT NULL,
	`category` text NOT NULL,
	`title` text NOT NULL,
	`identity_json` text NOT NULL,
	`product_json` text,
	`state` text NOT NULL,
	`conflicted` integer DEFAULT 0 NOT NULL,
	`fingerprint` text NOT NULL,
	`first_seen` integer NOT NULL,
	`observed_at` integer NOT NULL,
	`ingested_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT "price_products_state" CHECK("price_products"."state" IN ('observed','out-of-stock')),
	CONSTRAINT "price_products_conflicted" CHECK("price_products"."conflicted" IN (0,1)),
	CONSTRAINT "price_products_key_length" CHECK(length("price_products"."listing_key") BETWEEN 1 AND 160),
	CONSTRAINT "price_products_title_length" CHECK(length("price_products"."title")<=1000),
	CONSTRAINT "price_products_identity_json" CHECK(json_valid("price_products"."identity_json")),
	CONSTRAINT "price_products_product_json" CHECK("price_products"."product_json" IS NULL OR json_valid("price_products"."product_json")),
	CONSTRAINT "price_products_observed_order" CHECK("price_products"."observed_at">=0 AND "price_products"."first_seen">=0 AND "price_products"."first_seen"<="price_products"."observed_at"),
	CONSTRAINT "price_products_lifetime" CHECK("price_products"."expires_at"<="price_products"."observed_at"+3600000 AND "price_products"."expires_at"<="price_products"."ingested_at"+3600000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `price_products_listing_key_unique` ON `price_products` (`listing_key`);--> statement-breakpoint
CREATE INDEX `price_products_item` ON `price_products` (`retailer_id`,`item_id`,`row_id`);--> statement-breakpoint
CREATE INDEX `price_products_category` ON `price_products` (`category`,`row_id`);--> statement-breakpoint
CREATE INDEX `price_products_retailer` ON `price_products` (`retailer_id`,`row_id`);--> statement-breakpoint
CREATE INDEX `price_products_observed` ON `price_products` (`observed_at`,`row_id`);
--> statement-breakpoint
CREATE VIRTUAL TABLE price_products_fts USING fts5(title,content='price_products',content_rowid='row_id',tokenize='unicode61',detail='none',columnsize=0,prefix='2 3 4');
--> statement-breakpoint
CREATE TRIGGER price_products_fts_insert AFTER INSERT ON price_products
BEGIN
  INSERT INTO price_products_fts(rowid,title) VALUES(NEW.row_id,NEW.title);
END;
--> statement-breakpoint
CREATE TRIGGER price_products_fts_delete AFTER DELETE ON price_products
BEGIN
  INSERT INTO price_products_fts(price_products_fts,rowid,title) VALUES('delete',OLD.row_id,OLD.title);
END;
--> statement-breakpoint
CREATE TRIGGER price_products_fts_update AFTER UPDATE ON price_products
WHEN NEW.title IS NOT OLD.title
BEGIN
  INSERT INTO price_products_fts(price_products_fts,rowid,title)
  VALUES('delete',OLD.row_id,OLD.title);
  INSERT INTO price_products_fts(rowid,title)
  VALUES(NEW.row_id,NEW.title);
END;
