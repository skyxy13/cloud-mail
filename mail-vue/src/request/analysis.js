import http from '@/axios/index.js'

export function analysisEcharts(timeZone) {
    return http.get('/analysis/echarts',{params: {timeZone}});
}

// 监控看板
export function analysisDashboard(days = 30) {
    return http.get('/analysis/dashboard', {params: {days}});
}