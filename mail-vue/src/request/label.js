import http from '@/axios/index.js';

export function labelList() {
    return http.get('/label/list')
}

export function labelAdd(data) {
    return http.post('/label/add', data)
}

export function labelSet(data) {
    return http.put('/label/set', data)
}

export function labelDelete(labelId) {
    return http.delete('/label/delete?labelId=' + labelId)
}

export function labelBind(labelId, emailIds) {
    return http.post('/label/bind', {labelId, emailIds})
}

export function labelUnbind(labelId, emailIds) {
    return http.post('/label/unbind', {labelId, emailIds})
}
