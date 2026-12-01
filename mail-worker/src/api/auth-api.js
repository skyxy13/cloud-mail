import app from '../hono/hono';
import result from '../model/result';
import authService from '../service/auth-service';
import userContext from '../security/user-context';

// 登录设备
app.get('/auth/session/list', async (c) => {
	const list = await authService.sessionList(c, userContext.getUserId(c));
	return c.json(result.ok(list));
});

app.delete('/auth/session/kick', async (c) => {
	await authService.kickSession(c, userContext.getUserId(c), c.req.query('token'));
	return c.json(result.ok());
});

app.post('/auth/session/kick-others', async (c) => {
	await authService.kickOthers(c, userContext.getUserId(c));
	return c.json(result.ok());
});

// 两步验证
app.get('/auth/totp/status', async (c) => {
	const status = await authService.totpStatus(c, userContext.getUserId(c));
	return c.json(result.ok(status));
});

app.post('/auth/totp/setup', async (c) => {
	const data = await authService.setupTotp(c, userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.post('/auth/totp/enable', async (c) => {
	const data = await authService.enableTotp(c, await c.req.json(), userContext.getUserId(c));
	// 恢复码只在这里返回一次，前端要展示给用户保存
	return c.json(result.ok(data));
});

app.post('/auth/totp/recovery/regenerate', async (c) => {
	const data = await authService.regenerateRecovery(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.post('/auth/totp/disable', async (c) => {
	await authService.disableTotp(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok());
});
