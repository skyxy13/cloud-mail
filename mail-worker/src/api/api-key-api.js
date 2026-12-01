import app from '../hono/hono';
import result from '../model/result';
import apiKeyService from '../service/api-key-service';
import userContext from '../security/user-context';

app.get('/apikey/list', async (c) => {
	const list = await apiKeyService.list(c, userContext.getUserId(c));
	return c.json(result.ok(list));
});

app.post('/apikey/create', async (c) => {
	const data = await apiKeyService.create(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.put('/apikey/set', async (c) => {
	const row = await apiKeyService.set(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(row));
});

app.delete('/apikey/delete', async (c) => {
	await apiKeyService.remove(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok());
});
