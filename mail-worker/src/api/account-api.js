import app from '../hono/hono';
import accountService from '../service/account-service';
import result from '../model/result';
import userContext from '../security/user-context';
import settingService from '../service/setting-service';
import storageService from '../service/storage-service';
import BizError from '../error/biz-error';
import { t } from '../i18n/i18n';

app.get('/account/list', async (c) => {
	const list = await accountService.list(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok(list));
});

// 当前邮箱的存储用量（容量上限在系统设置里配，默认 100MB）
// 管理员代发：列出系统内任意邮箱（用于写信页选择发件人）
app.get('/account/admin/all', async (c) => {
	const user = userContext.getUser(c);
	if (!user || user.email !== c.env.admin) {
		throw new BizError(t('onlyAdminAllowed'), 403);
	}

	const { keyword = '', size = 30 } = c.req.query();
	const list = await accountService.adminSearchAccounts(c, {
		keyword: String(keyword).trim(),
		size: Number(size) || 30
	});
	return c.json(result.ok(list));
});

// 容量清理：占用最大的邮件列表
app.get('/account/storage/top', async (c) => {
	const { accountId, size } = c.req.query();
	const list = await storageService.topEmails(c, Number(accountId), Number(size) || 20);
	return c.json(result.ok(list));
});

// 容量清理：按条件批量清理（逻辑删除，进回收站）
app.post('/account/storage/clean', async (c) => {
	const num = await storageService.cleanup(c, await c.req.json());
	return c.json(result.ok(num));
});

app.get('/account/storage', async (c) => {
	const setting = await settingService.query(c);
	const accountId = Number(c.req.query('accountId'));
	const data = await storageService.stat(c, setting, accountId, userContext.getUserId(c));
	return c.json(result.ok(data));
});

app.delete('/account/delete', async (c) => {
	await accountService.delete(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.post('/account/add', async (c) => {
	const account = await accountService.add(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok(account));
});

app.put('/account/setName', async (c) => {
	await accountService.setName(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.put('/account/setAllReceive', async (c) => {
	await accountService.setAllReceive(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.put('/account/setAsTop', async (c) => {
	await accountService.setAsTop(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok());
});
