import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { dbInit } from '../src/init/init';
import webpushUtils from '../src/utils/webpush-utils';
import pushService from '../src/service/push-service';
import orm from '../src/entity/orm';
import pushSubscription from '../src/entity/push-subscription';
import user from '../src/entity/user';
import { eq } from 'drizzle-orm';

function makeContext() {
	const store = new Map();
	return {
		env,
		req: { param: () => env.jwt_secret, header: (name) => (String(name).toLowerCase() === 'user-agent' ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile Safari' : undefined), text: async () => '' },
		text: (v) => new Response(v), json: (v) => new Response(JSON.stringify(v)),
		get: (k) => store.get(k), set: (k, v) => store.set(k, v)
	};
}

// 浏览器侧：生成一个订阅用的 ECDH 密钥与 auth
async function makeBrowserKeys() {
	const pair = await crypto.subtle.generateKey({name: 'ECDH', namedCurve: 'P-256'}, true, ['deriveBits']);
	const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
	const raw = webpushUtils.rawPublicKeyFromJwk(jwk);
	const auth = crypto.getRandomValues(new Uint8Array(16));
	return {
		pair,
		p256dh: webpushUtils.base64UrlEncode(raw),
		auth: webpushUtils.base64UrlEncode(auth)
	};
}

describe('web push', () => {
	beforeAll(async () => {
		await dbInit.init(makeContext());
	});

	it('generates stable VAPID keys and a signed JWT', async () => {
		const c = makeContext();
		const first = await pushService.publicKey(c);
		const second = await pushService.publicKey(c);
		expect(first).toBe(second);
		expect(first.length).toBeGreaterThan(80);

		const keys = await pushService.vapidKeys(c);
		const authorization = await webpushUtils.vapidAuthorization('https://push.example.com/abc', keys);
		expect(authorization.startsWith('vapid t=')).toBe(true);
		expect(authorization).toContain(', k=');

		const jwt = authorization.replace('vapid t=', '').split(',')[0];
		const [headerPart, payloadPart, signaturePart] = jwt.split('.');
		const payload = JSON.parse(new TextDecoder().decode(webpushUtils.base64UrlDecode(payloadPart)));
		expect(payload.aud).toBe('https://push.example.com');
		expect(payload.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));

		// 用公钥验证签名（ES256，签名是 r||s）
		const publicKey = await crypto.subtle.importKey(
			'jwk',
			{jwk: keys.privateJwk}.jwk ? {kty: 'EC', crv: 'P-256', x: keys.privateJwk.x, y: keys.privateJwk.y, ext: true} : {},
			{name: 'ECDSA', namedCurve: 'P-256'}, false, ['verify']
		);
		const ok = await crypto.subtle.verify({name: 'ECDSA', hash: 'SHA-256'}, publicKey,
			webpushUtils.base64UrlDecode(signaturePart),
			new TextEncoder().encode(headerPart + '.' + payloadPart));
		expect(ok).toBe(true);
	});

	it('encrypts a payload the subscriber can decrypt (aes128gcm round trip)', async () => {
		const browser = await makeBrowserKeys();
		const body = await webpushUtils.encryptPayload('{"title":"新邮件"}', browser.p256dh, browser.auth);

		// 解析请求体：salt(16) | rs(4) | idlen(1) | as_public(65) | ciphertext
		const salt = body.slice(0, 16);
		const idLength = body[20];
		const asPublic = body.slice(21, 21 + idLength);
		const ciphertext = body.slice(21 + idLength);

		const uaPublicRaw = webpushUtils.base64UrlDecode(browser.p256dh);
		const asPublicKey = await crypto.subtle.importKey('raw', asPublic, {name: 'ECDH', namedCurve: 'P-256'}, false, []);
		const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits({name: 'ECDH', public: asPublicKey}, browser.pair.privateKey, 256));

		const encoder = new TextEncoder();
		const keyInfo = new Uint8Array([...encoder.encode('WebPush: info\0'), ...uaPublicRaw, ...asPublic]);
		const hkdfKey = await crypto.subtle.importKey('raw', sharedSecret, 'HKDF', false, ['deriveBits']);
		const ikm = new Uint8Array(await crypto.subtle.deriveBits({name: 'HKDF', hash: 'SHA-256', salt: webpushUtils.base64UrlDecode(browser.auth), info: keyInfo}, hkdfKey, 256));

		const ikmKey = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
		const cekBytes = new Uint8Array(await crypto.subtle.deriveBits({name: 'HKDF', hash: 'SHA-256', salt, info: encoder.encode('Content-Encoding: aes128gcm\0')}, ikmKey, 256));

		const aesKey = await crypto.subtle.importKey('raw', cekBytes.slice(0, 16), 'AES-GCM', false, ['decrypt']);
		const plaintext = new Uint8Array(await crypto.subtle.decrypt({name: 'AES-GCM', iv: cekBytes.slice(16, 28), tagLength: 128}, aesKey, ciphertext));

		// 去掉末尾 0x02 定界符
		const text = new TextDecoder().decode(plaintext.slice(0, plaintext.length - 1));
		expect(text).toBe('{"title":"新邮件"}');
	});

	it('stores subscriptions and prunes dead ones when pushing', async () => {
		const c = makeContext();
		const userRow = await orm(c).insert(user).values({ email: 'push-user@example.com', password: 'x', salt: 's', type: 1 }).returning().get();

		const browser = await makeBrowserKeys();
		await pushService.subscribe(c, {
			endpoint: 'https://push.example.com/dead-sub',
			p256dh: browser.p256dh,
			auth: browser.auth
		}, userRow.userId);
		expect(await pushService.count(c, userRow.userId)).toBe(1);

		// 同 endpoint 再订阅一次不会重复插入
		await pushService.subscribe(c, {
			endpoint: 'https://push.example.com/dead-sub',
			p256dh: browser.p256dh,
			auth: browser.auth
		}, userRow.userId);
		expect(await pushService.count(c, userRow.userId)).toBe(1);

		// 推送时 410 表示订阅已失效，应被清理
		globalThis.fetch = async () => new Response('gone', {status: 410});
		const sent = await pushService.notify(c, userRow.userId, {title: 'x'});
		expect(sent).toBe(0);
		expect(await pushService.count(c, userRow.userId)).toBe(0);

		// 取消订阅
		await pushService.subscribe(c, {
			endpoint: 'https://push.example.com/alive',
			p256dh: browser.p256dh,
			auth: browser.auth
		}, userRow.userId);
		await pushService.unsubscribe(c, {endpoint: 'https://push.example.com/alive'}, userRow.userId);
		expect(await pushService.count(c, userRow.userId)).toBe(0);
	});

	it('only pushes received mail', async () => {
		const c = makeContext();
		const sentResult = await pushService.notifyNewMail(c, {userId: 1, type: 1, subject: 'sent'});
		expect(sentResult).toBe(0);
	});
});
