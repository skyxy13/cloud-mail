import app from '../hono/hono';
import result from '../model/result';
import ruleService from '../service/rule-service';
import userContext from '../security/user-context';

app.get('/rule/list', async (c) => {
	const list = await ruleService.list(c, userContext.getUserId(c));
	return c.json(result.ok(list));
});

app.post('/rule/add', async (c) => {
	const row = await ruleService.add(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(row));
});

app.put('/rule/set', async (c) => {
	const row = await ruleService.set(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(row));
});

app.delete('/rule/delete', async (c) => {
	await ruleService.delete(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok());
});
