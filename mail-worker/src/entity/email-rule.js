import { sqliteTable, integer, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const emailRule = sqliteTable('email_rule', {
	ruleId: integer('rule_id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull().default(0),
	name: text('name').notNull().default(''),
	enabled: integer('enabled').notNull().default(1),
	conditions: text('conditions').notNull().default('{}'),
	actions: text('actions').notNull().default('{}'),
	sort: integer('sort').notNull().default(0),
	createTime: text('create_time').notNull().default(sql`CURRENT_TIMESTAMP`)
});

export default emailRule;
