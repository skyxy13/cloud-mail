import { sqliteTable, integer, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const emailLabel = sqliteTable('email_label', {
	labelId: integer('label_id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull().default(0),
	name: text('name').notNull().default(''),
	color: text('color').notNull().default(''),
	sort: integer('sort').notNull().default(0),
	createTime: text('create_time').notNull().default(sql`CURRENT_TIMESTAMP`)
});

export default emailLabel;
