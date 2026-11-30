#!/usr/bin/env node
/**
 * 批量清理子邮箱账号（cloud-mail）
 *
 * 用法：
 *   node tools/cleanup-accounts.mjs --base https://mail.skyxy.ink --email admin@skyxy.ink --password 'xxx' --after test1@skyxy.ink
 *   node tools/cleanup-accounts.mjs --base https://mail.skyxy.ink --token '<JWT>' --after test1@skyxy.ink --yes
 *
 * 行为：
 *   1. 登录拿 token（或直接用 --token）
 *   2. 翻页拉取当前用户的全部子邮箱（/api/account/list，游标分页，每页最多 30）
 *   3. 找到 --after 指定的邮箱，把它之后（accountId 更大）的账号列为待删除
 *   4. 默认只打印清单（dry-run）；加 --yes 才真正调用 DELETE /api/account/delete
 *
 * 其它参数：--delay 毫秒（每次删除间隔，默认 80）、--size 每页条数（默认 30，上限 30）
 */

const args = process.argv.slice(2);

function arg(name, fallback = null) {
	const i = args.indexOf('--' + name);
	if (i === -1) return fallback;
	const next = args[i + 1];
	if (!next || next.startsWith('--')) return true;
	return next;
}

const base = String(arg('base', 'https://mail.skyxy.ink')).replace(/\/+$/, '');
const tokenArg = arg('token');
const email = arg('email');
const password = arg('password');
const after = arg('after');
const yes = Boolean(arg('yes', false));
const size = Math.min(Number(arg('size', 30)) || 30, 30);
const delay = Number(arg('delay', 80)) || 80;

if (!after || typeof after !== 'string') {
	console.error('缺少 --after <邮箱>：用于标记「从这个邮箱之后」的账号');
	process.exit(1);
}

if (!tokenArg && !(email && password)) {
	console.error('需要 --token <JWT> 或者 --email <账号> --password <密码>');
	process.exit(1);
}

async function api(path, options = {}) {
	const response = await fetch(base + path, {
		...options,
		headers: {
			'content-type': 'application/json',
			'accept-language': 'zh',
			...(options.headers || {})
		}
	});
	const text = await response.text();
	let body;
	try {
		body = JSON.parse(text);
	} catch {
		throw new Error('接口返回非 JSON（' + response.status + '）：' + text.slice(0, 200));
	}
	if (body.code !== 200) {
		throw new Error(`${path} 失败（${body.code}）：${body.message}`);
	}
	return body.data;
}

async function login() {
	if (tokenArg) return String(tokenArg);
	const data = await api('/api/login', {
		method: 'POST',
		body: JSON.stringify({ email, password })
	});
	return data.token;
}

async function listAll(token) {
	const all = [];
	let lastSort = undefined;
	let lastAccountId = undefined;
	for (let page = 1; page <= 500; page++) {
		const query = new URLSearchParams({ size: String(size) });
		if (lastSort !== undefined) query.set('lastSort', String(lastSort));
		if (lastAccountId !== undefined) query.set('accountId', String(lastAccountId));
		const rows = await api('/api/account/list?' + query.toString(), {
			headers: { authorization: token }
		});
		if (!rows || rows.length === 0) break;
		all.push(...rows);
		const last = rows[rows.length - 1];
		lastSort = last.sort;
		lastAccountId = last.accountId;
		process.stdout.write(`\r已拉取 ${all.length} 个账号…`);
		if (rows.length < size) break;
	}
	process.stdout.write('\n');
	return all;
}

const token = await login();
const me = await api('/api/my/loginUserInfo', { headers: { authorization: token } });
console.log(`账号：${me.email}（userId ${me.userId}）`);

const accounts = await listAll(token);
console.log(`共 ${accounts.length} 个子邮箱`);

const anchorIndex = accounts.findIndex(item => item.email === after);
if (anchorIndex === -1) {
	console.error(`没找到 ${after}，为避免误删，已中止。`);
	process.exit(2);
}

const anchor = accounts[anchorIndex];
// 以 accountId 作为「之后」的判据（批量添加时 sort 相同，accountId 单调递增）
const targets = accounts.filter(item => item.accountId > anchor.accountId);

console.log(`标记邮箱：${anchor.email}（accountId ${anchor.accountId}, sort ${anchor.sort}）`);
console.log(`待删除：${targets.length} 个\n`);

const rows = targets.map((item, i) => ({
	'#': i + 1,
	accountId: item.accountId,
	email: item.email,
	name: item.name,
	createTime: item.createTime
}));
if (rows.length) console.table(rows);

if (!yes) {
	console.log('\n这是 dry-run，没有删任何东西。确认无误后加 --yes 再跑一次。');
	process.exit(0);
}

let ok = 0;
const failed = [];
for (const item of targets) {
	try {
		await api('/api/account/delete?accountId=' + encodeURIComponent(item.accountId), {
			method: 'DELETE',
			headers: { authorization: token }
		});
		ok++;
	} catch (e) {
		failed.push({ accountId: item.accountId, email: item.email, error: e.message });
	}
	if (delay > 0) await new Promise(r => setTimeout(r, delay));
	process.stdout.write(`\r删除进度 ${ok + failed.length}/${targets.length}`);
}

console.log(`\n\n删除完成：成功 ${ok}，失败 ${failed.length}`);
if (failed.length) console.table(failed);

const rest = await listAll(token);
console.log(`剩余子邮箱 ${rest.length} 个：`);
console.table(rest.map((item, i) => ({ '#': i + 1, accountId: item.accountId, email: item.email, createTime: item.createTime })));
