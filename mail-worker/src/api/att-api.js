import app from '../hono/hono';
import result from '../model/result';
import userContext from '../security/user-context';
import attService from '../service/att-service';

// 附件直传：body 是文件二进制，文件名/类型放 header，返回可复用的存储 key
app.post('/att/upload', async (c) => {
	const data = await attService.uploadTemp(c, {
		filename: c.req.header('x-filename'),
		contentType: c.req.header('x-filetype')
	}, userContext.getUserId(c));
	return c.json(result.ok(data));
});
