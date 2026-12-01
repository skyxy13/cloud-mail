import { sqliteTable, integer, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const sendTask = sqliteTable('send_task', {
	taskId: integer('task_id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull().default(0),
	accountId: integer('account_id').notNull().default(0),
	payload: text('payload').notNull().default('{}'),
	payloadKey: text('payload_key').notNull().default(''),
	status: integer('status').notNull().default(0),
	attempts: integer('attempts').notNull().default(0),
	error: text('error').notNull().default(''),
	nextTime: text('next_time'),
	createTime: text('create_time').notNull().default(sql`CURRENT_TIMESTAMP`),
	updateTime: text('update_time').notNull().default(sql`CURRENT_TIMESTAMP`)
});

export default sendTask;
