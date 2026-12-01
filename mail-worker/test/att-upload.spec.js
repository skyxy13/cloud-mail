import { env } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import { dbInit } from '../src/init/init';
import attService from '../src/service/att-service';
import emailService from '../src/service/email-service';

function makeContext(bodyBytes = null) {
	const store = new Map();
	return {
		env,
		req: {
			param: () => env.jwt_secret,
			header: () => undefined,
			text: async () => '',
			arrayBuffer: async () => bodyBytes ? bodyBytes.buffer.slice(bodyBytes.byteOffset, bodyBytes.byteOffset + bodyBytes.byteLength) : new ArrayBuffer(0)
		},
		text: (v) => new Response(v), json: (v) => new Response(JSON.stringify(v)),
		get: (k) => store.get(k), set: (k, v) => store.set(k, v)
	};
}

describe('direct attachment upload', () => {
	beforeAll(async () => {
		await dbInit.init(makeContext());
	});

	it('stores bytes under the user temp prefix', async () => {
		const bytes = new Uint8Array([1, 2, 3, 4, 5]);
		const c = makeContext(bytes);
		const data = await attService.uploadTemp(c, {
			filename: encodeURIComponent('报告 v1.pdf'), contentType: 'application/pdf'
		}, 42);

		expect(data.key.startsWith('attachments/tmp/42/')).toBe(true);
		expect(data.size).toBe(5);
		expect(data.filename).toBe('报告 v1.pdf');

		const obj = await env.r2.get(data.key);
		expect(obj).not.toBeNull();
		expect((await obj.arrayBuffer()).byteLength).toBe(5);
	});

	it('rejects empty uploads and foreign keys', async () => {
		await expect(attService.uploadTemp(makeContext(new Uint8Array([])), {filename: 'a.txt'}, 42))
			.rejects.toThrow(/empty|为空/);

		await expect(emailService.loadAttachmentKeys(makeContext(), 42, [{key: 'attachments/tmp/99/other'}], ))
			.rejects.toThrow(/invalid|无效/);
	});

	it('loads own temp attachments back to base64', async () => {
		const bytes = new Uint8Array([65, 66, 67]);
		const up = await attService.uploadTemp(makeContext(bytes), {filename: 'x.txt', contentType: 'text/plain'}, 43);
		const list = await emailService.loadAttachmentKeys(makeContext(), 43, [{key: up.key, filename: 'x.txt', contentType: 'text/plain'}]);
		expect(list.length).toBe(1);
		expect(list[0].content).toBe('QUJD');
		expect(list[0].size).toBe(3);
	});
});
