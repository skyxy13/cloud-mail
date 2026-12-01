import http from '@/axios/index.js';

export function emailList(accountId, allReceive, emailId, timeSort, size, type, full, searchParams = {}, filters = {}) {
    const {type: searchType, text, startDate, endDate} = searchParams
    const {labelId, hasAttachment, unreadOnly} = filters || {}
    return http.get('/email/list', {
        params: {accountId, allReceive, emailId, timeSort, size, type, full, searchType, text, startDate, endDate, labelId, hasAttachment, unreadOnly}
    })
}

export function emailDelete(emailIds) {
    return http.delete('/email/delete?emailIds=' + emailIds)
}

export function emailLatest(emailId, accountId, allReceive) {
    return http.get('/email/latest', {params: {emailId, accountId, allReceive}, noMsg: true, timeout: 35 * 1000})
}

export function emailRead(emailIds) {
    return http.put('/email/read', {emailIds})
}

// 导出邮箱为 mbox（返回完整 response，便于读取 x-export-count 头）
export function emailExport(accountId, type, options = {}) {
    const {format = 'mbox', startId = 0, limit} = options
    return http.get('/email/export', {
        params: {accountId, type, format, startId, limit},
        responseType: 'blob',
        noMsg: true,
        timeout: 180000
    })
}

// 重发某条已发送邮件（失败/退信后重试）
export function emailResend(emailId) {
    return http.post('/email/resend', {emailId})
}

export function emailSend(form,progress) {
    return http.post('/email/send', form,{
        onUploadProgress: (e) => {
            progress(e)
        },
        noMsg: true
    })
}
