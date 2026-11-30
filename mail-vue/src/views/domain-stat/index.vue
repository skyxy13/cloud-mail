<template>
  <el-scrollbar class="domain-stat-scroll">
    <div class="domain-stat" v-loading="loading">
      <el-row :gutter="12" class="stat-row">
        <el-col :xs="24" :sm="12" :md="6">
          <el-card shadow="never" class="stat-card">
            <div class="stat-label">{{ $t('sendDomainConfigured') }}</div>
            <div class="stat-value">{{ summary.configuredDomains }}<span class="unit">/ {{ summary.totalDomains }}</span></div>
            <div class="stat-desc">{{ $t('sendDomainConfiguredDesc', {total: summary.totalDomains, rest: summary.unconfiguredDomains}) }}</div>
          </el-card>
        </el-col>
        <el-col :xs="24" :sm="12" :md="6">
          <el-card shadow="never" class="stat-card">
            <div class="stat-label">{{ $t('addableDomains') }}</div>
            <div class="stat-value">{{ summary.addableDomains }}<span class="unit">/ {{ summary.totalDomains }}</span></div>
            <div class="stat-desc">{{ $t('addableDomainsDesc', {total: summary.addableDomains}) }}</div>
          </el-card>
        </el-col>
        <el-col :xs="24" :sm="12" :md="6">
          <el-card shadow="never" class="stat-card">
            <div class="stat-label">{{ $t('sentTodayTotal') }}</div>
            <div class="stat-value">{{ summary.sentToday }}</div>
            <div class="stat-desc">{{ $t('sentTodayTotalDesc') }}</div>
          </el-card>
        </el-col>
        <el-col :xs="24" :sm="12" :md="6">
          <el-card shadow="never" class="stat-card">
            <div class="stat-label">{{ $t('myMailboxTotal') }}</div>
            <div class="stat-value">{{ summary.accounts }}</div>
            <div class="stat-desc">
              {{ summary.accountLimit > 0 ? $t('myMailboxTotalDesc', {limit: summary.accountLimit}) : $t('accountLimitUnlimited') }}
            </div>
          </el-card>
        </el-col>
      </el-row>

      <el-card shadow="never" class="block">
        <template #header>
          <div class="block-header">
            <span>{{ $t('providerCoverage') }}</span>
            <el-button link type="primary" @click="load">{{ $t('refresh') }}</el-button>
          </div>
        </template>
        <div class="provider-tags" v-if="providers.length > 0">
          <el-tag v-for="item in providers" :key="item.provider" type="success" effect="plain" round>
            {{ item.name }} × {{ item.domains }}
          </el-tag>
        </div>
        <div class="empty-tip" v-else>{{ $t('noData') }}</div>
        <div class="tip">{{ $t('domainStatTip') }}</div>
      </el-card>

      <el-card shadow="never" class="block">
        <template #header>{{ $t('configuredSendDomains') }}</template>
        <el-table :data="configuredList" size="default" max-height="360" style="width: 100%">
          <el-table-column :label="$t('domainSuffix')" min-width="190">
            <template #default="{ row }">
              <span class="mono">@{{ row.domain }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="$t('provider')" width="130">
            <template #default="{ row }">{{ row.providerName }}</template>
          </el-table-column>
          <el-table-column :label="$t('backupProvider')" width="130">
            <template #default="{ row }">{{ row.backupProviderName || '-' }}</template>
          </el-table-column>
          <el-table-column :label="$t('singleMailLimit')" width="110">
            <template #default="{ row }">{{ row.limitText || '-' }}</template>
          </el-table-column>
          <el-table-column :label="$t('todaySent')" width="150">
            <template #default="{ row }">
              <span v-if="row.dailyQuota > 0">{{ row.usedToday }} / {{ row.dailyQuota }}</span>
              <span v-else>{{ row.usedToday }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="$t('myMailboxes')" width="110">
            <template #default="{ row }">{{ row.accountCount }}</template>
          </el-table-column>
        </el-table>
        <div class="empty-tip" v-if="configuredList.length === 0">{{ $t('noData') }}</div>
      </el-card>

      <el-card shadow="never" class="block">
        <template #header>{{ $t('addableDomainList') }}</template>
        <el-table :data="addableList" size="default" max-height="420" style="width: 100%">
          <el-table-column :label="$t('domainSuffix')" min-width="190">
            <template #default="{ row }">
              <span class="mono">@{{ row.domain }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="$t('provider')" width="150">
            <template #default="{ row }">
              <el-tag v-if="row.configured" type="success" effect="plain" size="small">{{ row.providerName }}</el-tag>
              <el-tag v-else type="info" effect="plain" size="small">{{ $t('notConfigured') }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="$t('myMailboxes')" width="110">
            <template #default="{ row }">{{ row.accountCount }}</template>
          </el-table-column>
          <el-table-column :label="$t('domainLimitColumn')" width="110">
            <template #default="{ row }">
              {{ row.domainAccountLimit > 0 ? row.domainAccountLimit : $t('unlimited') }}
            </template>
          </el-table-column>
          <el-table-column :label="$t('canAdd')" min-width="200">
            <template #default="{ row }">
              <el-tag v-if="row.addable" type="success" size="small">{{ $t('canAdd') }}</el-tag>
              <template v-else>
                <el-tag type="warning" size="small">{{ $t('cannotAdd') }}</el-tag>
                <span class="reason">{{ $t(row.reason) }}</span>
              </template>
            </template>
          </el-table-column>
        </el-table>
        <div class="empty-tip" v-if="addableList.length === 0">{{ $t('noData') }}</div>
      </el-card>
    </div>
  </el-scrollbar>
</template>

<script setup>
  import { computed, onMounted, ref } from 'vue'
  import { domainStat } from '@/request/domain.js'

  const loading = ref(true)
  const domains = ref([])
  const providers = ref([])
  const summary = ref({
    totalDomains: 0,
    configDomains: 0,
    configuredDomains: 0,
    unconfiguredDomains: 0,
    usedProviders: 0,
    sendDomainsWithoutProvider: 0,
    sentToday: 0,
    accounts: 0,
    accountLimit: 0,
    addableDomains: 0
  })

  const configuredList = computed(() => domains.value.filter(item => item.configured))
  const addableList = computed(() => domains.value.filter(item => item.inConfig))

  function load() {
    loading.value = true
    domainStat().then(data => {
      domains.value = data.domains || []
      providers.value = data.providers || []
      summary.value = {...summary.value, ...(data.summary || {})}
    }).catch(() => {}).finally(() => {
      loading.value = false
    })
  }

  onMounted(load)
</script>

<style scoped lang="scss">
  .domain-stat-scroll {
    height: 100%;
  }

  .domain-stat {
    padding: 16px;
    box-sizing: border-box;
  }

  .stat-row {
    margin-bottom: 4px;
  }

  .stat-card {
    margin-bottom: 12px;
    border-radius: 10px;
  }

  .stat-label {
    font-size: 13px;
    color: var(--el-text-color-secondary);
  }

  .stat-value {
    margin-top: 6px;
    font-size: 26px;
    font-weight: 600;
    color: var(--el-text-color-primary);
    .unit {
      margin-left: 4px;
      font-size: 13px;
      font-weight: 400;
      color: var(--el-text-color-secondary);
    }
  }

  .stat-desc {
    margin-top: 6px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  .block {
    margin-bottom: 12px;
    border-radius: 10px;
  }

  .block-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .provider-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .tip {
    margin-top: 10px;
    font-size: 12px;
    line-height: 1.7;
    color: var(--el-text-color-secondary);
  }

  .empty-tip {
    padding: 12px 0;
    font-size: 13px;
    text-align: center;
    color: var(--el-text-color-secondary);
  }

  .mono {
    font-family: var(--el-font-family);
    font-weight: 500;
  }

  .reason {
    margin-left: 8px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  @media (max-width: 767px) {
    .domain-stat {
      padding: 10px;
    }
  }
</style>
