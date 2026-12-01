import { and, desc, eq, lt, like } from 'drizzle-orm';
import orm from '../entity/orm';
import auditLog from '../entity/audit-log';

// 审计日志：记录管理员的敏感操作，便于回溯
const auditService = {

	// 写日志失败不影响主流程
	async log(c, action, target, detail, actor) {
		try {
			// 登录等场景还没有 c.get('user')，允许显式传入操作人
			const user = actor && (actor.email || actor.userId) ? actor : (c.get?.('user') || {});
			const ip = c.req?.header?.('cf-connecting-ip')
				|| c.req?.header?.('x-real-ip')
				|| (c.req?.header?.('x-forwarded-for') || '').split(',')[0].trim()
				|| '';

			let text = '';
			if (typeof detail === 'string') {
				text = detail;
			} else if (detail !== undefined && detail !== null) {
				try {
					text = JSON.stringify(detail);
				} catch (e) {
					text = String(detail);
				}
			}

			await orm(c).insert(auditLog).values({
				userId: Number(user.userId) || 0,
				email: String(user.email || '').slice(0, 200),
				action: String(action || '').slice(0, 100),
				target: String(target || '').slice(0, 300),
				detail: text.slice(0, 2000),
				ip: String(ip || '').slice(0, 100)
			}).run();
		} catch (e) {
			console.warn('audit log failed: ' + (e?.message || e));
		}
	},

	async list(c, params) {
		let { auditId, size, action } = params;

		auditId = Number(auditId) || 0;
		size = Number(size) || 20;
		if (size > 100) size = 100;

		const filters = [];
		if (auditId > 0) filters.push(lt(auditLog.auditId, auditId));
		if (action) filters.push(like(auditLog.action, action + '%'));

		const where = filters.length === 0 ? undefined : filters.length === 1 ? filters[0] : and(...filters);

		const query = orm(c).select().from(auditLog);
		const rows = await (where ? query.where(where) : query)
			.orderBy(desc(auditLog.auditId))
			.limit(size)
			.all();

		return rows;
	}
};

export default auditService;
