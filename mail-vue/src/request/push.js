import http from '@/axios/index.js';

export function pushVapid() {
    return http.get('/push/vapid')
}

export function pushSubscribe(data) {
    return http.post('/push/subscribe', data)
}

export function pushUnsubscribe(endpoint) {
    return http.post('/push/unsubscribe', {endpoint})
}

export function pushCount() {
    return http.get('/push/count')
}
