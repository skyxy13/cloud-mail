import orm from '../entity/orm';
import email from '../entity/email';
import { eq, gt, asc } from 'drizzle-orm';

// 全文索引：用 FTS5(trigram) 维护邮件主题/正文/收发地址，支持中文子串搜索
const INDEX_TEXT_MAX = 4000;

const emailFtsService = {

	// 把 HTML 正文压缩成纯文本，控制索引体积
	normalize(value) {
		return String(value || '')
			.replace(/<style[\s\S]*?<\/style>/gi, ' ')
			.replace(/<script[\s\S]*?<\/script>/gi, ' ')
			.replace(/<[^>]+>/g, ' ')
			.replace(/&nbsp;/gi, ' ')
			.replace(/\s+/g, ' ')
			.trim()
			.slice(0, INDEX_TEXT_MAX);
	},

	async index(c, row) {
		try {
			if (!row?.emailId) return;
			const text = this.normalize((row.text || '') + ' ' + (row.content || ''));
			await c.env.db.prepare(
				'INSERT INTO email_fts(rowid, subject, text, send_email, name) VALUES (?, ?, ?, ?, ?)'
			).bind(row.emailId, row.subject || '', text, row.sendEmail || '', row.name || '').run();
		} catch (e) {
			console.warn('fts index failed: ' + (e?.message || e));
		}
	},

	async remove(c, emailId) {
		try {
			await c.env.db.prepare('DELETE FROM email_fts WHERE rowid = ?').bind(emailId).run();
		} catch (e) {
			console.warn('fts delete failed: ' + (e?.message || e));
		}
	},

	// 把查询词整理成 FTS5 安全表达式（每个词做前缀匹配，用 AND 组合）
	buildQuery(text) {
		const tokens = String(text || '')
			.split(/\s+/)
			.map(item => item.replace(/["*():^]/g, '').trim())
			.filter(item => item.length >= 2)
			.slice(0, 8);

		if (tokens.length === 0) return null;
		return tokens.map(item => '"' + item.replace(/"/g, '') + '"').join(' AND ');
	},

	// 只返回可用的 SQL 片段；查询词过短（trigram 需要 3 字符）时返回 null 让上层退回 LIKE
	matchSql(text) {
		const query = this.buildQuery(text);
		if (!query) return null;
		if (String(text || '').trim().length < 3) return null;
		return { query, sql: 'email.email_id IN (SELECT rowid FROM email_fts WHERE email_fts MATCH ?)' };
	},

	// 重建索引（/init 时调用）：游标分页推进，单次最多处理 maxRows 条
	async rebuild(c, maxRows = 5000) {
		let handled = 0;
		let cursor = 0;
		const pageSize = 200;

		try {
			while (handled < maxRows) {
				const rows = await orm(c).select({
					emailId: email.emailId, subject: email.subject, text: email.text,
					content: email.content, sendEmail: email.sendEmail, name: email.name
				}).from(email).where(gt(email.emailId, cursor)).orderBy(asc(email.emailId)).limit(pageSize).all();

				if (rows.length === 0) break;

				for (const row of rows) {
					await this.remove(c, row.emailId);
					await this.index(c, row);
					handled++;
				}

				cursor = rows[rows.length - 1].emailId;
			}
		} catch (e) {
			console.warn('fts rebuild failed: ' + (e?.message || e));
		}

		return handled;
	}
};

export default emailFtsService;
