// Web Push（RFC 8030 / 8291 / 8292 aes128gcm + VAPID）纯 WebCrypto 实现
const encoder = new TextEncoder();

function base64UrlEncode(bytes) {
	let binary = '';
	const array = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
	for (const byte of array) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(value) {
	const normalized = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
	const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
	const binary = atob(padded);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

function concatBytes(...arrays) {
	const total = arrays.reduce((sum, item) => sum + item.length, 0);
	const out = new Uint8Array(total);
	let offset = 0;
	for (const item of arrays) {
		out.set(item, offset);
		offset += item.length;
	}
	return out;
}

async function hkdf(salt, ikm, info, length) {
	const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
	const bits = await crypto.subtle.deriveBits({name: 'HKDF', hash: 'SHA-256', salt, info}, key, length * 8);
	return new Uint8Array(bits);
}

// 把 JWK 里的 x/y 拼成未压缩公钥点（0x04 || X || Y），Web Push 需要的 applicationServerKey
function rawPublicKeyFromJwk(jwk) {
	return concatBytes(new Uint8Array([0x04]), base64UrlDecode(jwk.x), base64UrlDecode(jwk.y));
}

const webpushUtils = {

	base64UrlEncode,
	base64UrlDecode,
	rawPublicKeyFromJwk,

	// 生成 VAPID 密钥对（ECDSA P-256），返回可持久化的 JWK 与给浏览器用的公钥
	async generateVapidKeys() {
		const pair = await crypto.subtle.generateKey({name: 'ECDSA', namedCurve: 'P-256'}, true, ['sign', 'verify']);
		const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
		const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);

		return {
			privateJwk,
			publicKey: base64UrlEncode(rawPublicKeyFromJwk(publicJwk))
		};
	},

	// VAPID 鉴权头：ES256 JWT
	async vapidAuthorization(endpoint, keys, subject) {
		const audience = new URL(endpoint).origin;
		const header = {typ: 'JWT', alg: 'ES256'};
		const payload = {
			aud: audience,
			exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
			sub: subject || 'mailto:admin@example.com'
		};

		const unsigned = base64UrlEncode(encoder.encode(JSON.stringify(header)))
			+ '.' + base64UrlEncode(encoder.encode(JSON.stringify(payload)));

		const key = await crypto.subtle.importKey(
			'jwk',
			{...keys.privateJwk, key_ops: ['sign'], ext: true},
			{name: 'ECDSA', namedCurve: 'P-256'},
			false,
			['sign']
		);

		const signature = await crypto.subtle.sign({name: 'ECDSA', hash: 'SHA-256'}, key, encoder.encode(unsigned));
		const jwt = unsigned + '.' + base64UrlEncode(new Uint8Array(signature));

		return 'vapid t=' + jwt + ', k=' + keys.publicKey;
	},

	// aes128gcm 加密：用订阅里的 p256dh / auth 加密 payload
	async encryptPayload(payloadText, p256dh, authSecret) {
		const uaPublic = base64UrlDecode(p256dh);
		const auth = base64UrlDecode(authSecret);

		const asPair = await crypto.subtle.generateKey({name: 'ECDH', namedCurve: 'P-256'}, true, ['deriveBits']);
		const asPublicJwk = await crypto.subtle.exportKey('jwk', asPair.publicKey);
		const asPublic = rawPublicKeyFromJwk(asPublicJwk);

		const uaKey = await crypto.subtle.importKey('raw', uaPublic, {name: 'ECDH', namedCurve: 'P-256'}, false, []);
		const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits({name: 'ECDH', public: uaKey}, asPair.privateKey, 256));

		// RFC 8291: IKM 先过一次 HKDF（salt=auth，info="WebPush: info\0" + ua_public + as_public）
		const keyInfo = concatBytes(encoder.encode('WebPush: info\0'), uaPublic, asPublic);
		const ikm = await hkdf(auth, sharedSecret, keyInfo, 32);

		const salt = crypto.getRandomValues(new Uint8Array(16));
		const cekBytes = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 32);

		const cek = cekBytes.slice(0, 16);
		const nonce = cekBytes.slice(16, 28);

		// 明文末尾加 0x02 作为最后一条记录的定界符
		const plaintext = concatBytes(encoder.encode(payloadText), new Uint8Array([0x02]));

		const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
		const ciphertext = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv: nonce, tagLength: 128}, aesKey, plaintext));

		// 请求体头部：salt(16) | rs(4) | idlen(1) | as_public(65) | ciphertext
		const recordSize = new Uint8Array([0x00, 0x00, 0x10, 0x00]);
		const idLength = new Uint8Array([asPublic.length]);

		return concatBytes(salt, recordSize, idLength, asPublic, ciphertext);
	},

	// 发送一条推送；返回 { ok, status, gone }
	async send(subscription, payloadText, keys, subject) {
		const body = await this.encryptPayload(payloadText, subscription.p256dh, subscription.auth);
		const authorization = await this.vapidAuthorization(subscription.endpoint, keys, subject);

		const response = await fetch(subscription.endpoint, {
			method: 'POST',
			headers: {
				'Authorization': authorization,
				'Content-Encoding': 'aes128gcm',
				'Content-Type': 'application/octet-stream',
				'TTL': '86400',
				'Urgency': 'normal'
			},
			body
		});

		return {
			ok: response.ok,
			status: response.status,
			// 404 / 410 表示订阅已失效，需要删除
			gone: response.status === 404 || response.status === 410
		};
	}
};

export default webpushUtils;
