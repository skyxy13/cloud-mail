// TOTP（RFC 6238）纯 WebCrypto 实现：base32 + HMAC-SHA1 + 30 秒步长
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;
const DIGITS = 6;

function base32Encode(bytes) {
	let bits = 0;
	let value = 0;
	let output = '';

	for (const byte of bytes) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
			bits -= 5;
		}
	}

	if (bits > 0) {
		output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
	}

	return output;
}

function base32Decode(input) {
	const cleaned = String(input || '').toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
	let bits = 0;
	let value = 0;
	const output = [];

	for (const char of cleaned) {
		const index = BASE32_ALPHABET.indexOf(char);
		if (index === -1) continue;
		value = (value << 5) | index;
		bits += 5;
		if (bits >= 8) {
			output.push((value >>> (bits - 8)) & 255);
			bits -= 8;
		}
	}

	return new Uint8Array(output);
}

const totpUtils = {

	base32Encode,
	base32Decode,

	generateSecret(length = 20) {
		const bytes = new Uint8Array(length);
		crypto.getRandomValues(bytes);
		return base32Encode(bytes);
	},

	async hotp(keyBytes, counter) {
		const counterBytes = new Uint8Array(8);
		let temp = counter;
		for (let i = 7; i >= 0; i--) {
			counterBytes[i] = temp & 0xff;
			temp = Math.floor(temp / 256);
		}

		const key = await crypto.subtle.importKey(
			'raw', keyBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']
		);
		const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, counterBytes));
		const offset = signature[signature.length - 1] & 0x0f;
		const binary = ((signature[offset] & 0x7f) << 24)
			| ((signature[offset + 1] & 0xff) << 16)
			| ((signature[offset + 2] & 0xff) << 8)
			| (signature[offset + 3] & 0xff);

		return String(binary % 10 ** DIGITS).padStart(DIGITS, '0');
	},

	// 允许前后各一个时间窗，容忍时钟漂移
	async verify(secret, code, window = 1) {
		const cleanCode = String(code || '').replace(/\s+/g, '');
		if (!secret || !/^\d{6}$/.test(cleanCode)) return false;

		const keyBytes = base32Decode(secret);
		if (keyBytes.length === 0) return false;

		const counter = Math.floor(Date.now() / 1000 / STEP_SECONDS);

		for (let i = -window; i <= window; i++) {
			if (await this.hotp(keyBytes, counter + i) === cleanCode) return true;
		}

		return false;
	},

	otpauthUri(secret, email, issuer = 'Cloud Mail') {
		const label = encodeURIComponent(issuer + ':' + (email || 'user'));
		const params = new URLSearchParams({
			secret,
			issuer,
			algorithm: 'SHA1',
			digits: String(DIGITS),
			period: String(STEP_SECONDS)
		});
		return 'otpauth://totp/' + label + '?' + params.toString();
	}
};

export default totpUtils;
