import { sqliteTable, integer, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const pushSubscription = sqliteTable('push_subscription', {
	subId: integer('sub_id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull().default(0),
	endpoint: text('endpoint').notNull().default(''),
	p256dh: text('p256dh').notNull().default(''),
	auth: text('auth').notNull().default(''),
	ua: text('ua').notNull().default(''),
	createTime: text('create_time').notNull().default(sql`CURRENT_TIMESTAMP`)
});

export default pushSubscription;
