import app from '../hono/hono';
import result from '../model/result';
import userContext from '../security/user-context';
import domainService from '../service/domain-service';

// 域名总览（需要 domain:query 权限）
app.get('/domain/stat', async (c) => {
	const stat = await domainService.stat(c, userContext.getUserId(c));
	return c.json(result.ok(stat));
});
