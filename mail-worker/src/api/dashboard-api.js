import app from '../hono/hono';
import result from '../model/result';
import dashboardService from '../service/dashboard-service';

// 监控看板（权限 analysis:query）
app.get('/analysis/dashboard', async (c) => {
	const data = await dashboardService.summary(c, Number(c.req.query('days')) || 30);
	return c.json(result.ok(data));
});
