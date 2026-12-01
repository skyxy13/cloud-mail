import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { dbInit } from '../src/init/init';
import orm from '../src/entity/orm';
import user from '../src/entity/user';
import account from '../src/entity/account';
import emailTable from '../src/entity/email';
import ruleService from '../src/service/rule-service';
import labelService from '../src/service/label-service';
import sendTaskService from '../src/service/send-task-service';
import emailFtsService from '../src/service/email-fts-service';
import emailService from '../src/service/email-service';

function makeContext() {
	const store = new Map();
	return {
		env,
		req: { param: () => env.jwt_secret, header: () => undefined, text: async () => '' },
		text: (v) => new Response(v), json: (v) => new Response(JSON.stringify(v)),
		get: (k) => store.get(k), set: (k, v) => store.set(k, v)
	};
}

describe('rules / bulk queue / short search', () => {
	let c, userRow, accountRow, label;

	beforeAll(async () => {
		c = makeContext();
		await dbInit.init(c);

		userRow = await orm(c).insert(user).values({email: 'rule-user@example.com', password: 'x', salt: 's', type: 1}).returning().get();
		accountRow = await orm(c).insert(account).values({
			email: 'rule-box@example.com', name: 'box', userId: userRow.userId, status: 0, allReceive: 0, sort: 0, isDel: 0
		}).returning().get();
		label = await labelService.add(c, {name: '规则标签', color: '#f56c6c'}, userRow.userId);
	});

	it('「是否有附件」条件使用调用方给的真实值（回归：附件入库晚于规则导致永不命中）', async () => {
		const attLabel = await labelService.add(c, {name: '附件标签', color: '#409eff'}, userRow.userId);
		const rule = await ruleService.add(c, {
			name: '只看附件',
			conditions: {hasAttachment: 1},
			actions: {labelId: attLabel.labelId}
		}, userRow.userId);

		const mkMail = (subject) => orm(c).insert(emailTable).values({
			sendEmail: 'sender@outside-test.com', name: 'sender', accountId: accountRow.accountId, userId: userRow.userId,
			subject, text: 'x', content: '<p>x</p>', toEmail: 'rule-box@example.com',
			recipient: '[]', cc: '[]', bcc: '[]', type: 0, status: 0, isDel: 0, unread: 0
		}).returning().get();

		// 有附件：规则应命中
		const withAtt = await mkMail('带附件邮件');
		const applied = await ruleService.applyOnReceive(c, withAtt, true);
		expect(applied).toContain(rule.ruleId);

		const rel = await c.env.db.prepare('select 1 as ok from email_label_rel where email_id = ? and label_id = ?')
			.bind(withAtt.emailId, attLabel.labelId).first();
		expect(rel).toBeTruthy();

		// 无附件：不应命中
		const withoutAtt = await mkMail('无附件邮件');
		const applied2 = await ruleService.applyOnReceive(c, withoutAtt, false);
		expect(applied2).not.toContain(rule.ruleId);
	});

	it('applies rules to incoming mail', async () => {
		const rule = await ruleService.add(c, {
			name: '发票邮件',
			conditions: {subjectContains: '发票'},
			actions: {labelId: label.labelId, markRead: 1, star: 1}
		}, userRow.userId);
		expect(rule.ruleId).toBeTruthy();

		const mail = await orm(c).insert(emailTable).values({
			sendEmail: 'billing@outside-test.com', name: 'billing', accountId: accountRow.accountId, userId: userRow.userId,
			subject: '本月发票已生成', text: 'x', content: '<p>x</p>', toEmail: 'rule-box@example.com',
			recipient: '[]', cc: '[]', bcc: '[]', type: 0, status: 0, isDel: 0, unread: 0
		}).returning().get();

		const applied = await ruleService.applyOnReceive(c, mail);
		expect(applied).toContain(rule.ruleId);

		const updated = await orm(c).select().from(emailTable).where(eq(emailTable.emailId, mail.emailId)).get();
		expect(updated.unread).toBe(1);

		// 星标存在 star 表里
		const starRow = await c.env.db.prepare('select 1 as ok from star where email_id = ? and user_id = ?')
			.bind(mail.emailId, userRow.userId).all();
		expect((starRow.results || []).length).toBe(1);

		const rel = await c.env.db.prepare('select * from email_label_rel where email_id = ? and label_id = ?')
			.bind(mail.emailId, label.labelId).all();
		expect((rel.results || []).length).toBe(1);

		// 不匹配的邮件不执行
		const other = await orm(c).insert(emailTable).values({
			sendEmail: 'friend@outside-test.com', name: 'friend', accountId: accountRow.accountId, userId: userRow.userId,
			subject: '周末聚一下', text: 'x', content: '<p>x</p>', toEmail: 'rule-box@example.com',
			recipient: '[]', cc: '[]', bcc: '[]', type: 0, status: 0, isDel: 0, unread: 0
		}).returning().get();
		expect(await ruleService.applyOnReceive(c, other)).toEqual([]);
	});

	it('queues bulk sending and advances in batches', async () => {
		const recipients = Array.from({length: 45}, (_, i) => 'r' + i + '@outside-test.com');
		const row = await sendTaskService.enqueueBulk(c, {
			userId: userRow.userId,
			accountId: accountRow.accountId,
			params: {receiveEmail: recipients, subject: '群发', content: '<p>x</p>', text: 'x'}
		});

		expect(row.taskId).toBeTruthy();
		const progress = await sendTaskService.progress(c, row.taskId, userRow.userId);
		expect(progress.total).toBe(45);
		expect(progress.remaining).toBe(45);
		expect(progress.bulk).toBe(true);

		const list = await sendTaskService.taskList(c, userRow.userId, {size: 10});
		expect(list.some(item => item.taskId === row.taskId)).toBe(true);
	});

	it('bigram index makes 2-character Chinese searchable', async () => {
		const mail = await orm(c).insert(emailTable).values({
			sendEmail: 'a@outside-test.com', name: 'a', accountId: accountRow.accountId, userId: userRow.userId,
			subject: '合同签署', text: '附件是合同扫描件', content: '<p>附件是合同扫描件</p>',
			recipient: '[]', cc: '[]', bcc: '[]', type: 0, status: 0, isDel: 0
		}).returning().get();

		await emailFtsService.index(c, mail);

		// 2 个字走 bigram 索引
		const short = emailFtsService.matchShortSql('合同');
		expect(short).toBeTruthy();

		const hits = await c.env.db.prepare('select rowid from email_fts_short where email_fts_short match ?')
			.bind(short.query).all();
		expect((hits.results || []).some(row => row.rowid === mail.emailId)).toBe(true);

		const list = await emailService.list(c, {
			accountId: accountRow.accountId, type: 'receive', size: 10, full: 0, text: '合同', searchType: 'full'
		}, userRow.userId);
		expect(list.list.some(item => item.emailId === mail.emailId)).toBe(true);
	});
});
