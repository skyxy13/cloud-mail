import { sqliteTable, integer, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const emailTemplate = sqliteTable('email_template', {
	templateId: integer('template_id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull().default(0),
	name: text('name').notNull().default(''),
	subject: text('subject').notNull().default(''),
	content: text('content').notNull().default(''),
	createTime: text('create_time').notNull().default(sql`CURRENT_TIMESTAMP`)
});

export default emailTemplate;
