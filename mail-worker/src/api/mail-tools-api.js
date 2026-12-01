import app from '../hono/hono';
import result from '../model/result';
import mailToolsService from '../service/mail-tools-service';
import userContext from '../security/user-context';

// ===== 模板 =====
app.get('/template/list', async (c) => {
	const list = await mailToolsService.templateList(c, userContext.getUserId(c));
	return c.json(result.ok(list));
});

app.post('/template/add', async (c) => {
	const row = await mailToolsService.templateAdd(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(row));
});

app.put('/template/set', async (c) => {
	const row = await mailToolsService.templateSet(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(row));
});

app.delete('/template/delete', async (c) => {
	await mailToolsService.templateDelete(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok());
});

// ===== 签名 =====
app.get('/signature/list', async (c) => {
	const list = await mailToolsService.signatureList(c, userContext.getUserId(c));
	return c.json(result.ok(list));
});

app.get('/signature/for', async (c) => {
	const row = await mailToolsService.signatureFor(c, userContext.getUserId(c), c.req.query('email'));
	return c.json(result.ok(row));
});

app.post('/signature/add', async (c) => {
	const row = await mailToolsService.signatureAdd(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(row));
});

app.put('/signature/set', async (c) => {
	const row = await mailToolsService.signatureSet(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(row));
});

app.delete('/signature/delete', async (c) => {
	await mailToolsService.signatureDelete(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok());
});

// ===== 通讯录 =====
app.get('/contact/list', async (c) => {
	const list = await mailToolsService.contactList(c, userContext.getUserId(c), c.req.query());
	return c.json(result.ok(list));
});

app.post('/contact/add', async (c) => {
	const row = await mailToolsService.contactAdd(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(row));
});

app.put('/contact/set', async (c) => {
	const row = await mailToolsService.contactSet(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(row));
});

app.delete('/contact/delete', async (c) => {
	const num = await mailToolsService.contactDelete(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok(num));
});

app.post('/contact/import', async (c) => {
	const data = await mailToolsService.contactImport(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.get('/contact/export', async (c) => {
	const csv = await mailToolsService.contactExport(c, userContext.getUserId(c));
	return new Response(csv, {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': 'attachment; filename="contacts.csv"'
		}
	});
});
