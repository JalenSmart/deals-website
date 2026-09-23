import { sqliteTable, text, integer, index, uniqueIndex, check } from "drizzle-orm/sqlite-core";
import {sql} from "drizzle-orm";
export const deals = sqliteTable("price_deals", { id:text("id").primaryKey(), data:text("data").notNull(), firstSeen:text("first_seen").notNull(), lastSeen:text("last_seen").notNull(), expiresAt:integer("expires_at").notNull() },t=>[index("price_deals_expiry").on(t.expiresAt),index('price_deals_penny').on(t.expiresAt,t.id).where(sql`json_extract(${t.data},'$.price')=0.01 AND json_extract(${t.data},'$.currency')='USD'`)]);
export const records = sqliteTable("price_records", { key:text("key").primaryKey(), kind:text("kind").notNull(), value:text("value").notNull(), updatedAt:integer("updated_at").notNull(), expiresAt:integer("expires_at") },t=>[index("price_records_kind").on(t.kind),index('price_records_expiry_key').on(t.expiresAt,t.key).where(sql`${t.expiresAt} IS NOT NULL`)]);
export const locks = sqliteTable("price_locks", { name:text("name").primaryKey(), owner:text("owner").notNull(), until:integer("until").notNull() });
export const limits = sqliteTable("price_limits", { key:text("key").primaryKey(), count:integer("count").notNull(), expiresAt:integer("expires_at").notNull() });
export const historySeries=sqliteTable("price_history_series",{
  seriesKey:text("series_key").primaryKey(),dealId:text("deal_id").notNull(),source:text("source").notNull(),currency:text("currency").notNull(),
  firstObservedAt:integer("first_observed_at").notNull(),firstRecordedAt:integer("first_recorded_at").notNull(),
  lastObservedAt:integer("last_observed_at").notNull(),lastRecordedAt:integer("last_recorded_at").notNull(),lastPriceCents:integer("last_price_cents").notNull(),
},t=>[index("price_history_series_listing").on(t.dealId,t.lastObservedAt,t.seriesKey),index("price_history_series_retention").on(t.lastRecordedAt),check("price_history_currency",sql`${t.currency}='USD'`),check("price_history_last_price",sql`${t.lastPriceCents} BETWEEN 0 AND 100000000`)]);
export const historyPoints=sqliteTable("price_history_points",{
  id:integer("id").primaryKey(),seriesKey:text("series_key").notNull(),dealId:text("deal_id").notNull(),
  observedAt:integer("observed_at").notNull(),recordedAt:integer("recorded_at").notNull(),priceCents:integer("price_cents").notNull(),
},t=>[uniqueIndex("price_history_points_series_time").on(t.seriesKey,t.observedAt),index("price_history_points_listing").on(t.dealId,t.observedAt,t.id),index("price_history_points_retention").on(t.observedAt),check("price_history_point_price",sql`${t.priceCents} BETWEEN 0 AND 100000000`)]);
export const products=sqliteTable('price_products',{
  rowId:integer('row_id').primaryKey({autoIncrement:true}),
  listingKey:text('listing_key').notNull().unique(),
  source:text('source').notNull(),retailerId:text('retailer_id').notNull(),itemId:text('item_id').notNull(),
  category:text('category').notNull(),title:text('title').notNull(),
  identityJson:text('identity_json').notNull(),productJson:text('product_json'),
  state:text('state').notNull(),conflicted:integer('conflicted').notNull().default(0),fingerprint:text('fingerprint').notNull(),
  firstSeen:integer('first_seen').notNull(),observedAt:integer('observed_at').notNull(),
  ingestedAt:integer('ingested_at').notNull(),expiresAt:integer('expires_at').notNull(),
},t=>[
  index('price_products_item').on(t.retailerId,t.itemId,t.rowId),
  index('price_products_category').on(t.category,t.rowId),
  index('price_products_retailer').on(t.retailerId,t.rowId),
  index('price_products_observed').on(t.observedAt,t.rowId),
  check('price_products_state',sql`${t.state} IN ('observed','out-of-stock')`),
  check('price_products_conflicted',sql`${t.conflicted} IN (0,1)`),
  check('price_products_key_length',sql`length(${t.listingKey}) BETWEEN 1 AND 160`),
  check('price_products_title_length',sql`length(${t.title})<=1000`),
  check('price_products_identity_json',sql`json_valid(${t.identityJson})`),
  check('price_products_product_json',sql`${t.productJson} IS NULL OR json_valid(${t.productJson})`),
  check('price_products_observed_order',sql`${t.observedAt}>=0 AND ${t.firstSeen}>=0 AND ${t.firstSeen}<=${t.observedAt}`),
  check('price_products_lifetime',sql`${t.expiresAt}<=${t.observedAt}+3600000 AND ${t.expiresAt}<=${t.ingestedAt}+3600000`),
]);
export const localReports=sqliteTable('price_local_reports',{
  id:text('id').primaryKey(),fingerprint:text('fingerprint').notNull(),identityKey:text('identity_key').notNull(),
  publicJson:text('public_json').notNull(),evidenceNote:text('evidence_note').notNull(),zip:text('zip').notNull(),retailerId:text('retailer_id').notNull(),
  state:text('state').notNull().default('pending'),revision:integer('revision').notNull().default(1),lastTransaction:text('last_transaction'),
  observedAt:integer('observed_at').notNull(),expiresAt:integer('expires_at').notNull(),createdAt:integer('created_at').notNull(),reviewedAt:integer('reviewed_at'),
},t=>[index('price_local_reports_public').on(t.zip,t.state,t.observedAt,t.id),index('price_local_reports_review').on(t.state,t.createdAt,t.id),
  check('price_local_reports_state',sql`${t.state} IN ('pending','approved','rejected','withdrawn')`),
  check('price_local_reports_json',sql`json_valid(${t.publicJson})`),
  check('price_local_reports_revision',sql`${t.revision}>=1`),
  check('price_local_reports_lifetime',sql`${t.observedAt}>=0 AND ${t.observedAt}<=${t.createdAt} AND ${t.expiresAt}>${t.observedAt} AND ${t.expiresAt}<=${t.observedAt}+21600000`),
]);
export const localHeads=sqliteTable('price_local_heads',{
  identityKey:text('identity_key').primaryKey(),reportId:text('report_id'),revision:integer('revision').notNull().default(0),observedAt:integer('observed_at').notNull().default(0),
},t=>[check('price_local_heads_revision',sql`${t.revision}>=0`)]);
export const localReviews=sqliteTable('price_local_reviews',{
  requestId:text('request_id').primaryKey(),fingerprint:text('fingerprint').notNull(),reportId:text('report_id').notNull(),revision:integer('revision').notNull(),
  decision:text('decision').notNull(),reason:text('reason').notNull(),reviewedAt:integer('reviewed_at').notNull(),resultJson:text('result_json').notNull(),
},t=>[uniqueIndex('price_local_reviews_report_revision').on(t.reportId,t.revision),check('price_local_reviews_decision',sql`${t.decision} IN ('approve','reject','withdraw')`),check('price_local_reviews_json',sql`json_valid(${t.resultJson})`)]);
