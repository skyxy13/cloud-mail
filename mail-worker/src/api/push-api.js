import app from '../hono/hono';
import result from '../model/result';
import pushService from '../service/push-service';
import userContext from '../security/user-context';

// 浏览器推送公钥（前端订阅时用）
app.get('/push/vapid', async (c) => {
	const publicKey = await pushService.publicKey(c);
	return c.json(result.ok({publicKey}));
});

app.post('/push/subscribe', async (c) => {
	const subId = await pushService.subscribe(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(subId));
});

app.post('/push/unsubscribe', async (c) => {
	await pushService.unsubscribe(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.get('/push/count', async (c) => {
	const num = await pushService.count(c, userContext.getUserId(c));
	return c.json(result.ok(num));
});
