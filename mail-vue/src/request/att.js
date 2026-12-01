import http from '@/axios/index.js';

// 附件直传：body 直接是文件二进制，文件名/类型放 header（header 只能是 ASCII，所以编码一下）
export function attUpload(file, onProgress) {
    return http.post('/att/upload', file, {
        headers: {
            'content-type': file.type || 'application/octet-stream',
            'x-filename': encodeURIComponent(file.name || 'attachment'),
            'x-filetype': file.type || 'application/octet-stream'
        },
        timeout: 300000,
        noMsg: true,
        onUploadProgress: (e) => {
            if (onProgress) onProgress(e)
        }
    })
}
