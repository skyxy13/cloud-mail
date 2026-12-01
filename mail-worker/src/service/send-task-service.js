import { and, asc, lte, eq, sql } from 'drizzle-orm';
import orm from '../entity/orm';
import sendTask from '../entity/send-task';

// 发送任务队列：站外发件失败后自动入队重试（断点续发），由 Durable Object alarm 驱动
const STATUS = { PENDING: 0, RUNNING: 1, DONE: 2, FAILED: 3 };
const MAX_ATTEMPTS = 3;
// 大群发每批收件人数
const BULK_BATCH = 20;

const sendTaskService = {

	// 入队：只保存「发信参数」，附件必须是直传的 key（base64 太大不适合进 D1）
	async enqueue(c, { userId, accountId, params, error }) {
		try {
			const attachments = Array.isArray(params?.attachments) ? params.attachments : [];
			if (attachments.some(item => item && item.content)) {
				// 有 base64 附件时不入队，避免把几 MB 的字符串写进 D1
				return null;
			}

			const payload = {
				accountId,
				name: params.name || '',
				receiveEmail: params.receiveEmail || [],
				ccEmail: params.ccEmail || [],
				bccEmail: params.bccEmail || [],
				subject: params.subject || '',
				content: params.content || params.html || '',
				text: params.text || '',
				replyTo: params.replyTo || '',
				attachmentKeys: Array.isArray(params.attachmentKeys) ? params.attachmentKeys : [],
				fromQueue: true
			};

			const nextTime = new Date(Date.now() + 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');

			const row = await orm(c).insert(sendTask).values({
				userId,
				accountId,
				payload: JSON.stringify(payload),
				status: STATUS.PENDING,
				attempts: 0,
				error: String(error || '').slice(0, 500),
				nextTime
			}).returning().get();

			await this.arm(c);
			return row;
		} catch (e) {
			console.warn('enqueue send task failed: ' + (e?.message || e));
			return null;
		}
	},

	// 大群发：整批收件人入队，队列分批投递（每批 20 个收件人）
	async enqueueBulk(c, {userId, accountId, params}) {
		const payload = {
			accountId,
			name: params.name || '',
			receiveEmail: params.receiveEmail || [],
			ccEmail: params.ccEmail || [],
			bccEmail: params.bccEmail || [],
			subject: params.subject || '',
			content: params.content || params.html || '',
			text: params.text || '',
			replyTo: params.replyTo || '',
			attachmentKeys: Array.isArray(params.attachmentKeys) ? params.attachmentKeys : [],
			attachments: Array.isArray(params.attachments) ? params.attachments : [],
			bulk: true,
			total: (params.receiveEmail || []).length,
			sent: 0,
			fromQueue: true
		};

		const nextTime = new Date(Date.now() + 5 * 1000).toISOString().slice(0, 19).replace('T', ' ');

		const row = await orm(c).insert(sendTask).values({
			userId, accountId,
			payload: JSON.stringify(payload),
			status: STATUS.PENDING,
			attempts: 0,
			error: '',
			nextTime
		}).returning().get();

		await this.arm(c);
		return row;
	},

	async progress(c, taskId, userId) {
		const row = await orm(c).select().from(sendTask)
			.where(and(eq(sendTask.taskId, Number(taskId)), eq(sendTask.userId, userId))).get();
		if (!row) return null;

		let payload = {};
		try {
			payload = JSON.parse(row.payload);
		} catch (e) {
			payload = {};
		}

		return {
			taskId: row.taskId,
			status: row.status,
			attempts: row.attempts,
			error: row.error,
			total: payload.total || 0,
			sent: payload.sent || 0,
			remaining: (payload.receiveEmail || []).length,
			bulk: !!payload.bulk
		};
	},

	async list(c, userId, size = 20) {
		return orm(c).select().from(sendTask)
			.where(eq(sendTask.userId, userId))
			.orderBy(asc(sendTask.taskId))
			.limit(size)
			.all();
	},

	// 队列里最近的执行时间（给 alarm 用）
	async nextDueTime(c) {
		const row = await orm(c).select({ nextTime: sendTask.nextTime }).from(sendTask)
			.where(eq(sendTask.status, STATUS.PENDING))
			.orderBy(asc(sendTask.nextTime))
			.limit(1)
			.get();
		return row?.nextTime || null;
	},

	// 执行到期任务：重新调用一次正常发信流程（fromQueue 标记避免再次入队）
	async runDue(c, limit = 5) {
		const now = new Date().toISOString().slice(0, 19).replace('T', ' ');

		const tasks = await orm(c).select().from(sendTask)
			.where(and(eq(sendTask.status, STATUS.PENDING), lte(sendTask.nextTime, now)))
			.orderBy(asc(sendTask.nextTime))
			.limit(limit)
			.all();

		if (tasks.length === 0) return 0;

		// 延迟 import，避免循环依赖（email-service 也 import 本服务）
		const { default: emailService } = await import('./email-service');

		let handled = 0;

		for (const task of tasks) {
			await orm(c).update(sendTask).set({ status: STATUS.RUNNING, updateTime: sql`CURRENT_TIMESTAMP` })
				.where(eq(sendTask.taskId, task.taskId)).run();

			let params = {};
			try {
				params = JSON.parse(task.payload);
			} catch (e) {
				params = null;
			}

			if (!params) {
				await orm(c).update(sendTask).set({ status: STATUS.FAILED, error: 'invalid payload' })
					.where(eq(sendTask.taskId, task.taskId)).run();
				continue;
			}

			try {
				// 大群发：一次只投一批，剩下的留到下一次
				if (params.bulk && Array.isArray(params.receiveEmail) && params.receiveEmail.length > BULK_BATCH) {
					const chunk = params.receiveEmail.slice(0, BULK_BATCH);
					const rest = params.receiveEmail.slice(BULK_BATCH);

					await emailService.send(c, {...params, receiveEmail: chunk}, task.userId);

					const nextPayload = {
						...params,
						receiveEmail: rest,
						sent: (params.sent || 0) + chunk.length
					};
					const nextTime = new Date(Date.now() + 30 * 1000).toISOString().slice(0, 19).replace('T', ' ');

					await orm(c).update(sendTask).set({
						payload: JSON.stringify(nextPayload),
						status: STATUS.PENDING,
						// 这一批成功了，把失败计数清零：只有「连续失败」才放弃
						attempts: 0,
						error: '',
						nextTime,
						updateTime: sql`CURRENT_TIMESTAMP`
					}).where(eq(sendTask.taskId, task.taskId)).run();

					await this.arm(c);
					handled++;
					continue;
				}

				await emailService.send(c, params, task.userId);

				// 大群发最后一批：把进度补满，界面显示 x/x 而不是 (x-n)/x
				if (params.bulk) {
					params.sent = params.total || (params.sent || 0) + (params.receiveEmail || []).length;
					params.receiveEmail = [];
				}

				await orm(c).update(sendTask).set({
					status: STATUS.DONE,
					attempts: task.attempts + 1,
					error: '',
					payload: JSON.stringify(params),
					updateTime: sql`CURRENT_TIMESTAMP`
				}).where(eq(sendTask.taskId, task.taskId)).run();
				handled++;
			} catch (e) {
				const attempts = task.attempts + 1;
				const failed = attempts >= MAX_ATTEMPTS;
				// 指数退避：2/4/8 分钟
				const delayMs = Math.min(2 ** attempts, 8) * 60 * 1000;
				const nextTime = new Date(Date.now() + delayMs).toISOString().slice(0, 19).replace('T', ' ');
				await orm(c).update(sendTask).set({
					status: failed ? STATUS.FAILED : STATUS.PENDING,
					attempts,
					error: String(e?.message || e).slice(0, 500),
					nextTime,
					updateTime: sql`CURRENT_TIMESTAMP`
				}).where(eq(sendTask.taskId, task.taskId)).run();
			}
		}

		return handled;
	},

	// 失败/待发送任务列表（给前端「发送队列」看）
	async taskList(c, userId, params = {}) {
		const rows = await orm(c).select().from(sendTask)
			.where(eq(sendTask.userId, userId))
			.orderBy(asc(sendTask.taskId))
			.limit(Math.min(Number(params.size) || 20, 100))
			.all();

		return rows.map(row => {
			let payload = {};
			try {
				payload = JSON.parse(row.payload);
			} catch (e) {
				payload = {};
			}

			return {
				taskId: row.taskId,
				status: row.status,
				attempts: row.attempts,
				error: row.error,
				nextTime: row.nextTime,
				createTime: row.createTime,
				subject: payload.subject || '',
				recipients: (payload.receiveEmail || []).length,
				total: payload.total || 0,
				sent: payload.sent || 0,
				bulk: !!payload.bulk
			};
		});
	},

	// 手动重试：把任务拉回待发送
	async retryTask(c, taskId, userId) {
		const row = await orm(c).select().from(sendTask)
			.where(and(eq(sendTask.taskId, Number(taskId)), eq(sendTask.userId, userId))).get();
		if (!row) return false;

		const nextTime = new Date(Date.now() + 5 * 1000).toISOString().slice(0, 19).replace('T', ' ');
		await orm(c).update(sendTask).set({
			status: STATUS.PENDING, attempts: 0, nextTime, error: '', updateTime: sql`CURRENT_TIMESTAMP`
		}).where(eq(sendTask.taskId, row.taskId)).run();

		await this.arm(c);
		return true;
	},

	async deleteTask(c, taskId, userId) {
		await orm(c).delete(sendTask)
			.where(and(eq(sendTask.taskId, Number(taskId)), eq(sendTask.userId, userId))).run();
		return true;
	},

	async arm(c) {
		if (!c.env?.ws) return;
		try {
			await c.env.ws.getByName('scheduler').arm();
		} catch (e) {
			console.warn('arm send task failed: ' + (e?.message || e));
		}
	},

	status: STATUS
};

export default sendTaskService;
