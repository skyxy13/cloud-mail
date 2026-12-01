import { sqliteTable, integer, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const apiKey = sqliteTable('api_key', {
	keyId: integer('key_id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull().default(0),
	name: text('name').notNull().default(''),
	keyPrefix: text('key_prefix').notNull().default(''),
	keyHash: text('key_hash').notNull().default(''),
	domain: text('domain').notNull().default(''),
	dailyLimit: integer('daily_limit').notNull().default(0),
	usedToday: integer('used_today').notNull().default(0),
	usedDay: text('used_day').notNull().default(''),
	enabled: integer('enabled').notNull().default(1),
	lastUsed: text('last_used'),
	createTime: text('create_time').notNull().default(sql`CURRENT_TIMESTAMP`)
});

export default apiKey;
