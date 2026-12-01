import app from '../hono/hono';
import emailService from '../service/email-service';
import exportService from '../service/export-service';
import rateLimitService from '../service/rate-limit-service';
import auditService from '../service/audit-service';
import result from '../model/result';
import userContext from '../security/user-context';
import attService from '../service/att-service';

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
	const email = await emailService.send(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(email));
});

// 导出邮箱为 mbox（最多 500 封），权限沿用 email:query
app.get('/email/export', async (c) => {
	const userId = userContext.getUserId(c);
	// 导出比较重，限制每个用户 10 分钟最多 3 次
	await rateLimitService.check(c, 'email-export', String(userId), 3, 600);
	const data = await exportService.toMbox(c, c.req.query(), userId);
	await auditService.log(c, 'email:export', 'accountId=' + (c.req.query('accountId') || ''), {count: data.count});
	const asciiName = 'mailbox.mbox';
	return new Response(data.content, {
		headers: {
			'content-type': 'application/mbox; charset=utf-8',
			'content-disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(data.filename)}`,
			'x-export-count': String(data.count),
			'x-export-limit': String(data.maxMessages)
		}
	});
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

