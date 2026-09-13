import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
export const deals = sqliteTable("price_deals", { id:text("id").primaryKey(), data:text("data").notNull(), firstSeen:text("first_seen").notNull(), lastSeen:text("last_seen").notNull(), expiresAt:integer("expires_at").notNull() },t=>[index("price_deals_expiry").on(t.expiresAt)]);
export const records = sqliteTable("price_records", { key:text("key").primaryKey(), kind:text("kind").notNull(), value:text("value").notNull(), updatedAt:integer("updated_at").notNull(), expiresAt:integer("expires_at") },t=>[index("price_records_kind").on(t.kind)]);
export const locks = sqliteTable("price_locks", { name:text("name").primaryKey(), owner:text("owner").notNull(), until:integer("until").notNull() });
export const limits = sqliteTable("price_limits", { key:text("key").primaryKey(), count:integer("count").notNull(), expiresAt:integer("expires_at").notNull() });
