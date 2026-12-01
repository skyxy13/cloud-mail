import app from '../hono/hono';
import result from '../model/result';
import labelService from '../service/label-service';
import userContext from '../security/user-context';

app.get('/label/list', async (c) => {
	const list = await labelService.list(c, userContext.getUserId(c));
	return c.json(result.ok(list));
});

app.post('/label/add', async (c) => {
	const label = await labelService.add(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(label));
});

app.put('/label/set', async (c) => {
	const label = await labelService.set(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(label));
});

app.delete('/label/delete', async (c) => {
	await labelService.delete(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.post('/label/bind', async (c) => {
	const num = await labelService.bind(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(num));
});

app.post('/label/unbind', async (c) => {
	const num = await labelService.unbind(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(num));
});
