<template>
  <el-scrollbar class="dash-scroll">
    <div class="dash-page" v-loading="loading">
      <div class="dash-header">
        <div class="dash-title">{{ $t('dashboardTitle') }}</div>
        <div class="dash-actions">
          <el-radio-group v-model="days" size="small" @change="load">
            <el-radio-button :value="7">7 {{ $t('daysUnit') }}</el-radio-button>
            <el-radio-button :value="30">30 {{ $t('daysUnit') }}</el-radio-button>
            <el-radio-button :value="90">90 {{ $t('daysUnit') }}</el-radio-button>
          </el-radio-group>
          <el-button size="small" :loading="loading" @click="load">{{ $t('refresh') }}</el-button>
        </div>
      </div>

      <div class="dash-cards">
        <div class="dash-card">
          <div class="dash-card-label">{{ $t('dashTotalSent') }}</div>
          <div class="dash-card-value">{{ data.total }}</div>
          <div class="dash-card-sub">{{ $t('dashInDays', {days}) }}</div>
        </div>
        <div class="dash-card">
          <div class="dash-card-label">{{ $t('dashDeliveredRate') }}</div>
          <div class="dash-card-value success">{{ data.rates.delivered }}%</div>
          <div class="dash-card-sub">{{ $t('dashDeliveredCount', {count: data.status.delivered}) }}</div>
        </div>
        <div class="dash-card">
          <div class="dash-card-label">{{ $t('dashBouncedRate') }}</div>
          <div class="dash-card-value danger">{{ data.rates.bounced }}%</div>
          <div class="dash-card-sub">{{ $t('dashBouncedCount', {count: data.status.bounced}) }}</div>
        </div>
        <div class="dash-card">
          <div class="dash-card-label">{{ $t('dashComplained') }}</div>
          <div class="dash-card-value warn">{{ data.status.complained }}</div>
          <div class="dash-card-sub">{{ $t('dashRate', {rate: data.rates.complained}) }}</div>
        </div>
        <div class="dash-card">
          <div class="dash-card-label">{{ $t('dashFailed') }}</div>
          <div class="dash-card-value danger">{{ data.status.failed }}</div>
          <div class="dash-card-sub">{{ $t('dashRate', {rate: data.rates.failed}) }}</div>
        </div>
        <div class="dash-card">
          <div class="dash-card-label">{{ $t('dashQueue') }}</div>
          <div class="dash-card-value">{{ data.queue.pending }}</div>
          <div class="dash-card-sub">{{ $t('dashQueueSub', {failed: data.queue.failed}) }}</div>
        </div>
      </div>

      <div class="dash-section">
        <div class="dash-section-title">{{ $t('dashDaily') }}</div>
        <div class="dash-bars">
          <div class="dash-bar-row" v-for="item in data.daily" :key="item.day">
            <span class="dash-bar-day">{{ item.day.slice(5) }}</span>
            <div class="dash-bar-track">
              <div class="dash-bar total" :style="{width: barWidth(item.total) + '%'}"/>
              <div class="dash-bar delivered" :style="{width: barWidth(item.delivered) + '%'}"/>
            </div>
            <span class="dash-bar-value">{{ item.total }}<span class="dash-bar-delivered"> / {{ item.delivered }}</span></span>
          </div>
        </div>
        <div class="dash-legend">
          <span class="dash-legend-item"><i class="dot total"></i>{{ $t('dashSent') }}</span>
          <span class="dash-legend-item"><i class="dot delivered"></i>{{ $t('dashDelivered') }}</span>
        </div>
      </div>

      <div class="dash-grid">
        <div class="dash-section">
          <div class="dash-section-title">{{ $t('dashProviders') }}</div>
          <div class="dash-provider-row" v-for="item in data.providers" :key="item.provider">
            <span class="dash-provider-name">{{ item.provider }}</span>
            <div class="dash-bar-track">
              <div class="dash-bar delivered" :style="{width: providerWidth(item.num) + '%'}"/>
            </div>
            <span class="dash-bar-value">{{ item.num }} ({{ item.percent }}%)</span>
          </div>
          <div class="dash-empty" v-if="!data.providers.length">{{ $t('noData') }}</div>
        </div>

        <div class="dash-section">
          <div class="dash-section-title">{{ $t('dashStatus') }}</div>
          <div class="dash-status-row"><span>{{ $t('dashSent') }}</span><b>{{ data.status.sent }}</b></div>
          <div class="dash-status-row"><span>{{ $t('dashDelivered') }}</span><b>{{ data.status.delivered }}</b></div>
          <div class="dash-status-row"><span>{{ $t('dashDelayed') }}</span><b>{{ data.status.delayed }}</b></div>
          <div class="dash-status-row"><span>{{ $t('dashBounced') }}</span><b>{{ data.status.bounced }}</b></div>
          <div class="dash-status-row"><span>{{ $t('dashComplained') }}</span><b>{{ data.status.complained }}</b></div>
          <div class="dash-status-row"><span>{{ $t('dashFailed') }}</span><b>{{ data.status.failed }}</b></div>
          <div class="dash-status-row"><span>{{ $t('dashSuppressed') }}</span><b>{{ data.suppressed }}</b></div>
        </div>
      </div>
    </div>
  </el-scrollbar>
</template>

<script setup>
  import { onMounted, reactive, ref } from 'vue'
  import { analysisDashboard } from '@/request/analysis.js'

  defineOptions({name: 'dashboard'})

  const loading = ref(false)
  const days = ref(30)

  const data = reactive({
    total: 0,
    status: {sent: 0, delivered: 0, bounced: 0, complained: 0, delayed: 0, failed: 0},
    rates: {delivered: 0, bounced: 0, complained: 0, failed: 0},
    providers: [],
    daily: [],
    queue: {pending: 0, failed: 0},
    suppressed: 0
  })

  function barWidth(value) {
    const max = Math.max(...data.daily.map(item => item.total), 1)
    return Math.max(0, Math.min(100, Math.round((value / max) * 100)))
  }

  function providerWidth(value) {
    const max = Math.max(...data.providers.map(item => item.num), 1)
    return Math.max(2, Math.min(100, Math.round((value / max) * 100)))
  }

  function load() {
    loading.value = true
    analysisDashboard(days.value).then(result => {
      if (!result) return
      data.total = result.total || 0
      Object.assign(data.status, result.status || {})
      Object.assign(data.rates, result.rates || {})
      data.providers = result.providers || []
      data.daily = result.daily || []
      Object.assign(data.queue, result.queue || {})
      data.suppressed = result.suppressed || 0
    }).catch(() => {}).finally(() => {
      loading.value = false
    })
  }

  onMounted(load)
</script>

<style scoped lang="scss">
  .dash-scroll {
    height: 100%;
  }

  .dash-page {
    padding: 16px;
    box-sizing: border-box;
  }

  .dash-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 14px;
  }

  .dash-title {
    font-size: 16px;
    font-weight: 600;
  }

  .dash-actions {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .dash-cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 12px;
    margin-bottom: 16px;
  }

  .dash-card {
    padding: 14px;
    border-radius: 10px;
    background: var(--el-fill-color-light);
  }

  .dash-card-label {
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  .dash-card-value {
    margin: 6px 0 2px;
    font-size: 22px;
    font-weight: 600;

    &.success { color: var(--el-color-success); }
    &.danger { color: var(--el-color-danger); }
    &.warn { color: var(--el-color-warning); }
  }

  .dash-card-sub {
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  .dash-section {
    margin-bottom: 16px;
    padding: 14px;
    border-radius: 10px;
    border: 1px solid var(--el-border-color-lighter);
  }

  .dash-section-title {
    margin-bottom: 10px;
    font-size: 14px;
    font-weight: 600;
  }

  .dash-bar-row,
  .dash-provider-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 3px 0;
  }

  .dash-bar-day {
    width: 46px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  .dash-bar-track {
    position: relative;
    flex: 1 1 auto;
    height: 10px;
    border-radius: 5px;
    background: var(--el-fill-color);
    overflow: hidden;
  }

  .dash-bar {
    position: absolute;
    left: 0;
    top: 0;
    height: 100%;
    border-radius: 5px;

    &.total { background: var(--el-color-primary-light-5); }
    &.delivered { background: var(--el-color-success); }
  }

  .dash-bar-value {
    width: 90px;
    text-align: right;
    font-size: 12px;
    color: var(--el-text-color-regular);
  }

  .dash-bar-delivered {
    color: var(--el-color-success);
  }

  .dash-provider-name {
    width: 110px;
    font-size: 12px;
  }

  .dash-legend {
    margin-top: 8px;
    display: flex;
    gap: 16px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  .dash-legend-item {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;

    &.total { background: var(--el-color-primary-light-5); }
    &.delivered { background: var(--el-color-success); }
  }

  .dash-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
    gap: 16px;
  }

  .dash-status-row {
    display: flex;
    justify-content: space-between;
    padding: 4px 0;
    font-size: 13px;
    border-bottom: 1px dashed var(--el-border-color-lighter);
  }

  .dash-empty {
    padding: 12px 0;
    text-align: center;
    font-size: 13px;
    color: var(--el-text-color-secondary);
  }
</style>
