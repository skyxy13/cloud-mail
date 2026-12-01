import { sqliteTable, integer, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const emailLabelRel = sqliteTable('email_label_rel', {
	relId: integer('rel_id').primaryKey({ autoIncrement: true }),
	labelId: integer('label_id').notNull().default(0),
	emailId: integer('email_id').notNull().default(0),
	userId: integer('user_id').notNull().default(0),
	createTime: text('create_time').notNull().default(sql`CURRENT_TIMESTAMP`)
});

export default emailLabelRel;
