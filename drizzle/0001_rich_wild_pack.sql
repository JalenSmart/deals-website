CREATE TABLE `price_history_points` (
	`id` integer PRIMARY KEY NOT NULL,
	`series_key` text NOT NULL,
	`deal_id` text NOT NULL,
	`observed_at` integer NOT NULL,
	`recorded_at` integer NOT NULL,
	`price_cents` integer NOT NULL,
	CONSTRAINT "price_history_point_price" CHECK("price_history_points"."price_cents" BETWEEN 0 AND 100000000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `price_history_points_series_time` ON `price_history_points` (`series_key`,`observed_at`);--> statement-breakpoint
CREATE INDEX `price_history_points_listing` ON `price_history_points` (`deal_id`,`observed_at`,`id`);--> statement-breakpoint
CREATE INDEX `price_history_points_retention` ON `price_history_points` (`observed_at`);--> statement-breakpoint
CREATE TABLE `price_history_series` (
	`series_key` text PRIMARY KEY NOT NULL,
	`deal_id` text NOT NULL,
	`source` text NOT NULL,
	`currency` text NOT NULL,
	`first_observed_at` integer NOT NULL,
	`first_recorded_at` integer NOT NULL,
	`last_observed_at` integer NOT NULL,
	`last_recorded_at` integer NOT NULL,
	`last_price_cents` integer NOT NULL,
	CONSTRAINT "price_history_currency" CHECK("price_history_series"."currency"='USD'),
	CONSTRAINT "price_history_last_price" CHECK("price_history_series"."last_price_cents" BETWEEN 0 AND 100000000)
);
--> statement-breakpoint
CREATE INDEX `price_history_series_listing` ON `price_history_series` (`deal_id`,`last_observed_at`,`series_key`);--> statement-breakpoint
CREATE INDEX `price_history_series_retention` ON `price_history_series` (`last_recorded_at`);
--> statement-breakpoint
-- Record actual subsequent observations only; no reference-price backfill.
CREATE VIEW price_history_input_v1 AS
SELECT parsed.*, json_array(1,source,retailer_id,deal_id,url,currency,condition,
      json(CASE membership_type WHEN 'true' THEN 'true' WHEN 'false' THEN 'false' ELSE 'null' END),
      price_context,item_id,seller_id,variant_id,offer_id,store_id,postal_code,city,state) AS series_key
FROM (
  SELECT fields.*,(CAST(strftime('%s',source_time) AS INTEGER)*1000 + CAST(substr(strftime('%f',source_time),4,3) AS INTEGER)) AS observed_at,CAST(round(raw_price*100) AS INTEGER) AS price_cents
  FROM (
    SELECT deal_id,expires_at,payload,CASE WHEN json_type(payload,'$.source')='text' THEN NULLIF(trim(json_extract(payload,'$.source'),char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)),'') END AS source,
      CASE WHEN json_type(payload,'$.retailerId')='text' THEN NULLIF(trim(json_extract(payload,'$.retailerId'),char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)),'') END AS retailer_id,
      CASE WHEN json_type(payload,'$.id')='text' THEN NULLIF(trim(json_extract(payload,'$.id'),char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)),'') END AS payload_id,
      CASE WHEN json_type(payload,'$.url')='text' THEN NULLIF(trim(json_extract(payload,'$.url'),char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)),'') END AS url,
      CASE WHEN json_type(payload,'$.currency')='text' THEN NULLIF(trim(json_extract(payload,'$.currency'),char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)),'') END AS currency,
      CASE WHEN json_type(payload,'$.condition')='text' THEN NULLIF(trim(json_extract(payload,'$.condition'),char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)),'') END AS condition,
      CASE WHEN json_type(payload,'$.priceContext')='text' THEN NULLIF(trim(json_extract(payload,'$.priceContext'),char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)),'') END AS price_context,
      CASE WHEN json_type(payload,'$.productIdentity.itemId')='text' THEN NULLIF(trim(json_extract(payload,'$.productIdentity.itemId'),char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)),'') END AS item_id,
      CASE WHEN json_type(payload,'$.productIdentity.sellerId')='text' THEN NULLIF(trim(json_extract(payload,'$.productIdentity.sellerId'),char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)),'') END AS seller_id,
      CASE WHEN json_type(payload,'$.productIdentity.variantId')='text' THEN NULLIF(trim(json_extract(payload,'$.productIdentity.variantId'),char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)),'') END AS variant_id,
      CASE WHEN json_type(payload,'$.productIdentity.offerId')='text' THEN NULLIF(trim(json_extract(payload,'$.productIdentity.offerId'),char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)),'') END AS offer_id,
      CASE WHEN json_type(payload,'$.sourceLocation.storeId')='text' THEN NULLIF(trim(json_extract(payload,'$.sourceLocation.storeId'),char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)),'') END AS store_id,
      CASE WHEN json_type(payload,'$.sourceLocation.postalCode')='text' THEN NULLIF(trim(json_extract(payload,'$.sourceLocation.postalCode'),char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)),'') END AS postal_code,
      CASE WHEN json_type(payload,'$.sourceLocation.city')='text' THEN NULLIF(trim(json_extract(payload,'$.sourceLocation.city'),char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)),'') END AS city,
      COALESCE(CASE WHEN json_type(payload,'$.sourceLocation.state')='text' THEN NULLIF(trim(json_extract(payload,'$.sourceLocation.state'),char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)),'') END,CASE WHEN json_type(payload,'$.sourceLocation.stateOrProvinceCode')='text' THEN NULLIF(trim(json_extract(payload,'$.sourceLocation.stateOrProvinceCode'),char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)),'') END) AS state,
      json_type(payload,'$.membershipRequired') AS membership_type,
      json_extract(payload,'$.lastChecked') AS source_time,
      json_extract(payload,'$.price') AS raw_price
    FROM (SELECT id AS deal_id,expires_at,CASE WHEN json_valid(data) THEN data ELSE '{}' END AS payload FROM price_deals)
  ) AS fields
  WHERE payload_id=deal_id AND length(deal_id) BETWEEN 1 AND 200
    AND length(source) BETWEEN 1 AND 40 AND length(retailer_id) BETWEEN 1 AND 40
    AND length(url) BETWEEN 1 AND 2048 AND currency='USD'
    AND condition IN ('new','used','open-box','refurbished','unknown')
    AND (membership_type IS NULL OR membership_type IN ('null','true','false'))
    AND (json_type(payload,'$.priceContext') IS NULL OR json_type(payload,'$.priceContext') IN ('null','text')) AND
      (json_type(payload,'$.productIdentity.itemId') IS NULL OR json_type(payload,'$.productIdentity.itemId') IN ('null','text')) AND
      (json_type(payload,'$.productIdentity.sellerId') IS NULL OR json_type(payload,'$.productIdentity.sellerId') IN ('null','text')) AND
      (json_type(payload,'$.productIdentity.variantId') IS NULL OR json_type(payload,'$.productIdentity.variantId') IN ('null','text')) AND
      (json_type(payload,'$.productIdentity.offerId') IS NULL OR json_type(payload,'$.productIdentity.offerId') IN ('null','text')) AND
      (json_type(payload,'$.sourceLocation.storeId') IS NULL OR json_type(payload,'$.sourceLocation.storeId') IN ('null','text')) AND
      (json_type(payload,'$.sourceLocation.postalCode') IS NULL OR json_type(payload,'$.sourceLocation.postalCode') IN ('null','text')) AND
      (json_type(payload,'$.sourceLocation.city') IS NULL OR json_type(payload,'$.sourceLocation.city') IN ('null','text')) AND
      (json_type(payload,'$.sourceLocation.state') IS NULL OR json_type(payload,'$.sourceLocation.state') IN ('null','text'))
    AND (json_type(payload,'$.sourceLocation.stateOrProvinceCode') IS NULL OR json_type(payload,'$.sourceLocation.stateOrProvinceCode') IN ('null','text'))
    AND (price_context IS NULL OR length(price_context)<=80)
    AND (item_id IS NULL OR length(item_id)<=200) AND (seller_id IS NULL OR length(seller_id)<=200)
    AND (variant_id IS NULL OR length(variant_id)<=200) AND (offer_id IS NULL OR length(offer_id)<=200)
    AND (store_id IS NULL OR length(store_id)<=200) AND (postal_code IS NULL OR length(postal_code)<=40)
    AND (city IS NULL OR length(city)<=120) AND (state IS NULL OR length(state)<=120)
    AND json_type(payload,'$.price') IN ('integer','real')
    AND raw_price BETWEEN 0 AND 1000000 AND abs(raw_price*100-round(raw_price*100))<0.00001
    AND json_type(payload,'$.lastChecked')='text'
    AND strftime('%Y-%m-%dT%H:%M:%fZ',source_time)=CASE WHEN length(source_time)=20 THEN substr(source_time,1,19)||'.000Z' ELSE source_time END
) AS parsed
WHERE observed_at BETWEEN (CAST(strftime('%s','now') AS INTEGER)*1000 + CAST(substr(strftime('%f','now'),4,3) AS INTEGER))-2592000000 AND (CAST(strftime('%s','now') AS INTEGER)*1000 + CAST(substr(strftime('%f','now'),4,3) AS INTEGER))+300000
  AND expires_at>(CAST(strftime('%s','now') AS INTEGER)*1000 + CAST(substr(strftime('%f','now'),4,3) AS INTEGER))
  AND length(json_array(1,source,retailer_id,deal_id,url,currency,condition,
      json(CASE membership_type WHEN 'true' THEN 'true' WHEN 'false' THEN 'false' ELSE 'null' END),
      price_context,item_id,seller_id,variant_id,offer_id,store_id,postal_code,city,state))<=8192;

-- Keep current listings monotonic for all writers without caller SQL duplication.
-- A conflicting INSERT uses its existing row's BEFORE UPDATE guard instead.
--> statement-breakpoint
CREATE TRIGGER price_history_reject_stale_insert BEFORE INSERT ON price_deals
WHEN NOT EXISTS(SELECT 1 FROM price_deals WHERE id=NEW.id)
  AND EXISTS(SELECT 1 FROM price_history_series s WHERE s.deal_id=NEW.id
    AND ((CAST(strftime('%s',json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.lastChecked')) AS INTEGER)*1000 + CAST(substr(strftime('%f',json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.lastChecked')),4,3) AS INTEGER)) IS NULL OR s.last_observed_at>=(CAST(strftime('%s',json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.lastChecked')) AS INTEGER)*1000 + CAST(substr(strftime('%f',json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.lastChecked')),4,3) AS INTEGER))))
BEGIN SELECT RAISE(IGNORE); END;

--> statement-breakpoint
CREATE TRIGGER price_history_reject_stale_update BEFORE UPDATE OF data ON price_deals
WHEN ((CAST(strftime('%s',json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.lastChecked')) AS INTEGER)*1000 + CAST(substr(strftime('%f',json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.lastChecked')),4,3) AS INTEGER)) IS NOT NULL AND (
  (CAST(strftime('%s',json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.lastChecked')) AS INTEGER)*1000 + CAST(substr(strftime('%f',json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.lastChecked')),4,3) AS INTEGER)) IS NULL OR (CAST(strftime('%s',json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.lastChecked')) AS INTEGER)*1000 + CAST(substr(strftime('%f',json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.lastChecked')),4,3) AS INTEGER))<(CAST(strftime('%s',json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.lastChecked')) AS INTEGER)*1000 + CAST(substr(strftime('%f',json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.lastChecked')),4,3) AS INTEGER))
  OR ((CAST(strftime('%s',json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.lastChecked')) AS INTEGER)*1000 + CAST(substr(strftime('%f',json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.lastChecked')),4,3) AS INTEGER))=(CAST(strftime('%s',json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.lastChecked')) AS INTEGER)*1000 + CAST(substr(strftime('%f',json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.lastChecked')),4,3) AS INTEGER)) AND NOT (json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.price') IS json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.price')
    AND json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.source') IS json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.source')
    AND json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.retailerId') IS json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.retailerId')
    AND json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.id') IS json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.id')
    AND json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.url') IS json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.url')
    AND json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.currency') IS json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.currency')
    AND json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.condition') IS json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.condition')
    AND json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.membershipRequired') IS json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.membershipRequired')
    AND json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.priceContext') IS json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.priceContext')
    AND json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.productIdentity') IS json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.productIdentity')
    AND json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.sourceLocation') IS json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.sourceLocation')))))
  OR EXISTS(SELECT 1 FROM price_history_series s WHERE s.deal_id=NEW.id
    AND ((CAST(strftime('%s',json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.lastChecked')) AS INTEGER)*1000 + CAST(substr(strftime('%f',json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.lastChecked')),4,3) AS INTEGER)) IS NULL OR s.last_observed_at>(CAST(strftime('%s',json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.lastChecked')) AS INTEGER)*1000 + CAST(substr(strftime('%f',json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.lastChecked')),4,3) AS INTEGER))))
BEGIN SELECT RAISE(IGNORE); END;

--> statement-breakpoint
CREATE TRIGGER price_history_after_insert AFTER INSERT ON price_deals BEGIN

  INSERT INTO price_history_points(series_key,deal_id,observed_at,recorded_at,price_cents)
  SELECT v.series_key,v.deal_id,v.observed_at,(CAST(strftime('%s','now') AS INTEGER)*1000 + CAST(substr(strftime('%f','now'),4,3) AS INTEGER)),v.price_cents
  FROM price_history_input_v1 v LEFT JOIN price_history_series s ON s.series_key=v.series_key
  WHERE v.deal_id=NEW.id AND NOT EXISTS(SELECT 1 FROM price_history_series w WHERE w.deal_id=v.deal_id AND w.last_observed_at>=v.observed_at)
    AND (s.series_key IS NULL OR s.last_price_cents<>v.price_cents)
    AND NOT EXISTS(SELECT 1 FROM price_history_points p WHERE p.series_key=v.series_key AND p.observed_at=v.observed_at);

  INSERT INTO price_history_series(series_key,deal_id,source,currency,first_observed_at,first_recorded_at,last_observed_at,last_recorded_at,last_price_cents)
  SELECT v.series_key,v.deal_id,v.source,v.currency,v.observed_at,(CAST(strftime('%s','now') AS INTEGER)*1000 + CAST(substr(strftime('%f','now'),4,3) AS INTEGER)),v.observed_at,(CAST(strftime('%s','now') AS INTEGER)*1000 + CAST(substr(strftime('%f','now'),4,3) AS INTEGER)),v.price_cents
  FROM price_history_input_v1 v WHERE v.deal_id=NEW.id AND NOT EXISTS(SELECT 1 FROM price_history_series w WHERE w.deal_id=v.deal_id AND w.last_observed_at>=v.observed_at)
  ON CONFLICT(series_key) DO UPDATE SET
    last_observed_at=excluded.last_observed_at,last_recorded_at=excluded.last_recorded_at,last_price_cents=excluded.last_price_cents
  WHERE excluded.last_observed_at>price_history_series.last_observed_at;

  -- No deletes touch price_deals, locks, completion receipts or source status.
  DELETE FROM price_history_points WHERE deal_id=NEW.id AND
    (observed_at<(CAST(strftime('%s','now') AS INTEGER)*1000 + CAST(substr(strftime('%f','now'),4,3) AS INTEGER))-2592000000 OR id NOT IN
      (SELECT id FROM price_history_points WHERE deal_id=NEW.id ORDER BY observed_at DESC,id DESC LIMIT 120));
  DELETE FROM price_history_points WHERE deal_id=NEW.id AND series_key NOT IN
    (SELECT series_key FROM price_history_series WHERE deal_id=NEW.id ORDER BY last_observed_at DESC,series_key LIMIT 8);
  DELETE FROM price_history_series WHERE deal_id=NEW.id AND series_key NOT IN
    (SELECT series_key FROM price_history_series WHERE deal_id=NEW.id ORDER BY last_observed_at DESC,series_key LIMIT 8);
END;

--> statement-breakpoint
CREATE TRIGGER price_history_after_observation AFTER UPDATE OF data,last_seen ON price_deals
WHEN (
  (CAST(strftime('%s',json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.lastChecked')) AS INTEGER)*1000 + CAST(substr(strftime('%f',json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.lastChecked')),4,3) AS INTEGER)) IS NULL OR
  (CAST(strftime('%s',json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.lastChecked')) AS INTEGER)*1000 + CAST(substr(strftime('%f',json_extract(CASE WHEN json_valid(NEW.data) THEN NEW.data ELSE '{}' END,'$.lastChecked')),4,3) AS INTEGER))>(CAST(strftime('%s',json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.lastChecked')) AS INTEGER)*1000 + CAST(substr(strftime('%f',json_extract(CASE WHEN json_valid(OLD.data) THEN OLD.data ELSE '{}' END,'$.lastChecked')),4,3) AS INTEGER)))
BEGIN

  INSERT INTO price_history_points(series_key,deal_id,observed_at,recorded_at,price_cents)
  SELECT v.series_key,v.deal_id,v.observed_at,(CAST(strftime('%s','now') AS INTEGER)*1000 + CAST(substr(strftime('%f','now'),4,3) AS INTEGER)),v.price_cents
  FROM price_history_input_v1 v LEFT JOIN price_history_series s ON s.series_key=v.series_key
  WHERE v.deal_id=NEW.id AND NOT EXISTS(SELECT 1 FROM price_history_series w WHERE w.deal_id=v.deal_id AND w.last_observed_at>=v.observed_at)
    AND (s.series_key IS NULL OR s.last_price_cents<>v.price_cents)
    AND NOT EXISTS(SELECT 1 FROM price_history_points p WHERE p.series_key=v.series_key AND p.observed_at=v.observed_at);

  INSERT INTO price_history_series(series_key,deal_id,source,currency,first_observed_at,first_recorded_at,last_observed_at,last_recorded_at,last_price_cents)
  SELECT v.series_key,v.deal_id,v.source,v.currency,v.observed_at,(CAST(strftime('%s','now') AS INTEGER)*1000 + CAST(substr(strftime('%f','now'),4,3) AS INTEGER)),v.observed_at,(CAST(strftime('%s','now') AS INTEGER)*1000 + CAST(substr(strftime('%f','now'),4,3) AS INTEGER)),v.price_cents
  FROM price_history_input_v1 v WHERE v.deal_id=NEW.id AND NOT EXISTS(SELECT 1 FROM price_history_series w WHERE w.deal_id=v.deal_id AND w.last_observed_at>=v.observed_at)
  ON CONFLICT(series_key) DO UPDATE SET
    last_observed_at=excluded.last_observed_at,last_recorded_at=excluded.last_recorded_at,last_price_cents=excluded.last_price_cents
  WHERE excluded.last_observed_at>price_history_series.last_observed_at;

  -- No deletes touch price_deals, locks, completion receipts or source status.
  DELETE FROM price_history_points WHERE deal_id=NEW.id AND
    (observed_at<(CAST(strftime('%s','now') AS INTEGER)*1000 + CAST(substr(strftime('%f','now'),4,3) AS INTEGER))-2592000000 OR id NOT IN
      (SELECT id FROM price_history_points WHERE deal_id=NEW.id ORDER BY observed_at DESC,id DESC LIMIT 120));
  DELETE FROM price_history_points WHERE deal_id=NEW.id AND series_key NOT IN
    (SELECT series_key FROM price_history_series WHERE deal_id=NEW.id ORDER BY last_observed_at DESC,series_key LIMIT 8);
  DELETE FROM price_history_series WHERE deal_id=NEW.id AND series_key NOT IN
    (SELECT series_key FROM price_history_series WHERE deal_id=NEW.id ORDER BY last_observed_at DESC,series_key LIMIT 8);
END;
