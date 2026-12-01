import app from '../hono/hono';
import emailService from '../service/email-service';
import exportService from '../service/export-service';
import emailFtsService from '../service/email-fts-service';
import rateLimitService from '../service/rate-limit-service';
import auditService from '../service/audit-service';
import sendTaskService from '../service/send-task-service';
import result from '../model/result';
import userContext from '../security/user-context';
import attService from '../service/att-service';
import BizError from '../error/biz-error';
import { t } from '../i18n/i18n';

app.get('/email/list', async (c) => {
	const data = await emailService.list(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.get('/email/latest', async (c) => {
	const list = await emailService.latest(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok(list));
});

app.delete('/email/delete', async (c) => {
	await emailService.delete(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.get('/email/attList', async (c) => {
	const attList = await attService.list(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok(attList));
});

app.post('/email/send', async (c) => {
	const params = await c.req.json();
	const userId = userContext.getUserId(c);

	// 异步大群发：直接把整批收件人放进发送队列，由队列分批投递
	if (Number(params.async) === 1) {
		const row = await sendTaskService.enqueueBulk(c, {
			userId,
			accountId: Number(params.accountId),
			params
		});
		return c.json(result.ok({queued: true, taskId: row?.taskId, recipients: (params.receiveEmail || []).length}));
	}

	const email = await emailService.send(c, params, userId);
	return c.json(result.ok(email));
});

// 发送队列：列表 / 重试 / 删除
app.get('/email/task/list', async (c) => {
	const list = await sendTaskService.taskList(c, userContext.getUserId(c), c.req.query());
	return c.json(result.ok(list));
});

app.post('/email/task/retry', async (c) => {
	const params = await c.req.json();
	const ok = await sendTaskService.retryTask(c, params.taskId, userContext.getUserId(c));
	return c.json(result.ok(ok));
});

app.delete('/email/task/delete', async (c) => {
	await sendTaskService.deleteTask(c, c.req.query('taskId'), userContext.getUserId(c));
	return c.json(result.ok());
});

// 导出邮箱为 mbox（最多 500 封），权限沿用 email:query
app.get('/email/export', async (c) => {
	const userId = userContext.getUserId(c);
	const query = c.req.query();
	// 导出比较重，限制每个用户 10 分钟最多 3 次
	await rateLimitService.check(c, 'email-export', String(userId), 3, 600);

	// format=zip 导出每封一个 .eml 的压缩包；默认 mbox
	if (query.format === 'zip') {
		const data = await exportService.toZip(c, query, userId);
		await auditService.log(c, 'email:export', 'accountId=' + (query.accountId || ''), {count: data.count, format: 'zip'});
		return new Response(data.bytes, {
			headers: {
				'content-type': 'application/zip',
				'content-disposition': `attachment; filename="mailbox.zip"; filename*=UTF-8''${encodeURIComponent(data.filename)}`,
				'x-export-count': String(data.count),
				'x-export-last-id': String(data.lastId),
				'x-export-has-more': data.hasMore ? '1' : '0'
			}
		});
	}

	const data = await exportService.toMbox(c, query, userId);
	await auditService.log(c, 'email:export', 'accountId=' + (query.accountId || ''), {count: data.count});
	const asciiName = 'mailbox.mbox';
	return new Response(data.content, {
		headers: {
			'content-type': 'application/mbox; charset=utf-8',
			'content-disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(data.filename)}`,
			'x-export-count': String(data.count),
			'x-export-limit': String(data.maxMessages),
			'x-export-last-id': String(data.lastId),
			'x-export-has-more': data.hasMore ? '1' : '0'
		}
	});
});

// 重建全文索引（管理员手动触发，分批推进）
app.post('/email/fts/rebuild', async (c) => {
	const user = userContext.getUser(c);
	if (user.email !== c.env.admin) {
		throw new BizError(t('onlyAdminAllowed'), 403);
	}

	const params = await c.req.json().catch(() => ({}));
	// from = 上次返回的 lastId，用于超大邮箱分批续跑
	const result = await emailFtsService.rebuildFrom(c, Number(params.from) || 0, Number(params.maxRows) || 2000);
	return c.json(result.ok(result));
});

// 重发某条已发送邮件（失败 / 退信后可重试）
app.post('/email/resend', async (c) => {
	const params = await c.req.json();
	const email = await emailService.resend(c, Number(params.emailId), userContext.getUserId(c));
	return c.json(result.ok(email));
});

app.put('/email/read', async (c) => {
	await emailService.read(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok());
})

