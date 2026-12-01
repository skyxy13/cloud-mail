import { sqliteTable, integer, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const emailSignature = sqliteTable('email_signature', {
	signatureId: integer('signature_id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull().default(0),
	name: text('name').notNull().default(''),
	content: text('content').notNull().default(''),
	domain: text('domain').notNull().default(''),
	isDefault: integer('is_default').notNull().default(0),
	createTime: text('create_time').notNull().default(sql`CURRENT_TIMESTAMP`)
});

export default emailSignature;
