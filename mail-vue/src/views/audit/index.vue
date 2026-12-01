<template>
  <el-scrollbar class="audit-scroll">
    <div class="audit-page">
      <div class="audit-header">
        <div class="audit-title">{{ $t('auditLog') }}</div>
        <div class="audit-actions">
          <el-input v-model="action" :placeholder="$t('auditActionFilter')" clearable size="small"
                    class="audit-filter" @keyup.enter="reload"/>
          <el-button size="small" type="primary" :loading="loading" @click="reload">{{ $t('refresh') }}</el-button>
        </div>
      </div>

      <el-table :data="rows" size="default" style="width: 100%" v-loading="loading" max-height="calc(100vh - 210px)">
        <el-table-column :label="$t('auditTime')" width="170">
          <template #default="{ row }">{{ row.createTime }}</template>
        </el-table-column>
        <el-table-column :label="$t('auditOperator')" min-width="200">
          <template #default="{ row }">
            <span>{{ row.email || '-' }}</span>
            <span class="audit-ip">{{ row.ip }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('auditAction')" width="160">
          <template #default="{ row }">
            <el-tag size="small" effect="plain">{{ row.action }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="target" :label="$t('auditTarget')" min-width="180" show-overflow-tooltip/>
        <el-table-column :label="$t('auditDetail')" min-width="260">
          <template #default="{ row }">
            <span class="audit-detail">{{ row.detail }}</span>
          </template>
        </el-table-column>
      </el-table>

      <div class="audit-more" v-if="hasMore">
        <el-button link type="primary" :loading="loading" @click="loadMore">{{ $t('loadMore') }}</el-button>
      </div>
      <div class="audit-empty" v-if="!loading && rows.length === 0">{{ $t('noData') }}</div>
    </div>
  </el-scrollbar>
</template>

<script setup>
  import { onMounted, ref } from 'vue'
  import { auditList } from '@/request/audit'

  const PAGE_SIZE = 20
  const rows = ref([])
  const loading = ref(false)
  const hasMore = ref(false)
  const action = ref('')

  function fetchList(auditId) {
    loading.value = true
    return auditList({ auditId, size: PAGE_SIZE, action: action.value.trim() })
      .then(list => {
        const data = list || []
        rows.value = auditId ? [...rows.value, ...data] : data
        hasMore.value = data.length === PAGE_SIZE
      })
      .catch(() => {})
      .finally(() => {
        loading.value = false
      })
  }

  function reload() {
    fetchList(0)
  }

  function loadMore() {
    const last = rows.value[rows.value.length - 1]
    fetchList(last ? last.auditId : 0)
  }

  onMounted(reload)
</script>

<style scoped lang="scss">
  .audit-scroll {
    height: 100%;
  }

  .audit-page {
    padding: 16px;
    box-sizing: border-box;
  }

  .audit-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 12px;
  }

  .audit-title {
    font-size: 16px;
    font-weight: 600;
  }

  .audit-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .audit-filter {
    width: 200px;
  }

  .audit-ip {
    margin-left: 8px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  .audit-detail {
    font-size: 12px;
    color: var(--el-text-color-regular);
    word-break: break-all;
  }

  .audit-more,
  .audit-empty {
    padding: 12px 0;
    text-align: center;
    color: var(--el-text-color-secondary);
    font-size: 13px;
  }
</style>
