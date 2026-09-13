import { sqliteTable, text, integer, index, uniqueIndex, check } from "drizzle-orm/sqlite-core";
import {sql} from "drizzle-orm";
export const deals = sqliteTable("price_deals", { id:text("id").primaryKey(), data:text("data").notNull(), firstSeen:text("first_seen").notNull(), lastSeen:text("last_seen").notNull(), expiresAt:integer("expires_at").notNull() },t=>[index("price_deals_expiry").on(t.expiresAt)]);
export const records = sqliteTable("price_records", { key:text("key").primaryKey(), kind:text("kind").notNull(), value:text("value").notNull(), updatedAt:integer("updated_at").notNull(), expiresAt:integer("expires_at") },t=>[index("price_records_kind").on(t.kind)]);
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
