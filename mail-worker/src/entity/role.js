import { sqliteTable, text, integer} from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
export const role = sqliteTable('role', {
	roleId: integer('role_id').primaryKey({ autoIncrement: true }),
	name: text('name').notNull(),
	key: text('key').notNull(),
	description: text('description'),
	banEmail: text('ban_email').notNull().default(''),
	banEmailType: integer('ban_email_type').notNull().default(0),
	availDomain: text('avail_domain').default(''),
	sort: integer('sort'),
	isDefault: integer('is_default').default(0),
	createTime: text('create_time').default(sql`CURRENT_TIMESTAMP`).notNull(),
	userId: integer('user_id'),
	sendCount: integer('send_count'),
	sendType: text('send_type').default('count'),
	accountCount: integer('account_count'),
	// 各域名可添加的邮箱数量上限：{"skyxy.ink":3}；缺省或 0 表示该域名不限（仍受 accountCount 总上限约束）
	domainAccountLimit: text('domain_account_limit').notNull().default('{}')
});
export default role
