// 浏览器推送：新邮件通知（由 vite-plugin-pwa 生成的 SW 通过 importScripts 引入）
self.addEventListener('push', (event) => {
	let data = {};
	try {
		data = event.data ? event.data.json() : {};
	} catch (e) {
		data = {body: event.data ? event.data.text() : ''};
	}

	const title = data.title || '新邮件';
	const options = {
		body: data.body || '',
		icon: '/mail-pwa.png',
		badge: '/mail-pwa.png',
		tag: data.tag || 'cloud-mail-mail',
		renotify: true,
		data: {url: data.url || '/inbox'}
	};

	event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const url = (event.notification.data && event.notification.data.url) || '/inbox';

	event.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then((clientList) => {
		for (const client of clientList) {
			if ('focus' in client) {
				if ('navigate' in client) client.navigate(url).catch(() => {});
				return client.focus();
			}
		}
		if (self.clients.openWindow) return self.clients.openWindow(url);
		return null;
	}));
});
