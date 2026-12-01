import app from '../hono/hono';
import result from '../model/result';
import auditService from '../service/audit-service';

// 审计日志列表（权限 audit:query）
app.get('/audit/list', async (c) => {
	const list = await auditService.list(c, c.req.query());
	return c.json(result.ok(list));
});
