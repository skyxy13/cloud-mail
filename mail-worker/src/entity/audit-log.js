import { sqliteTable, integer, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const auditLog = sqliteTable('audit_log', {
	auditId: integer('audit_id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull().default(0),
	email: text('email').notNull().default(''),
	action: text('action').notNull().default(''),
	target: text('target').notNull().default(''),
	detail: text('detail').notNull().default(''),
	ip: text('ip').notNull().default(''),
	createTime: text('create_time').notNull().default(sql`CURRENT_TIMESTAMP`)
});

export default auditLog;
