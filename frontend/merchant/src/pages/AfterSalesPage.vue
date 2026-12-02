<script setup lang="ts">
// 售后审核与验收按工单状态显示可执行动作。
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { api, label, type AfterSale } from '../api'
import PageHeading from '../components/PageHeading.vue'
import LoadError from '../components/LoadError.vue'
const cases = ref<AfterSale[]>([])
const loading = ref(true)
const busy = ref(false)
const error = ref('')
const status = ref('')
const page = ref(1)
const dialog = ref(false)
const selected = ref<AfterSale>()
const decision = reactive({ approve: true, reason: '' })
const filtered = computed(() =>
  cases.value.filter((c) => !status.value || c.status === status.value),
)
const rows = computed(() => filtered.value.slice((page.value - 1) * 10, page.value * 10))
async function load() {
  loading.value = true
  error.value = ''
  try {
    const all: AfterSale[] = []
    for (let batchPage = 0; ; batchPage++) {
      const batch = await api<AfterSale[]>('/admin/after-sales?size=100&page=' + batchPage)
      all.push(...batch)
      if (batch.length < 100) break
    }
    cases.value = all
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    loading.value = false
  }
}
function open(c: AfterSale) {
  selected.value = c
  decision.approve = true
  decision.reason = ''
  dialog.value = true
}
async function decide() {
  if (!selected.value || busy.value) return
  if (!decision.reason.trim()) {
    ElMessage.warning('请填写审核理由')
    return
  }
  busy.value = true
  try {
    await api('/admin/after-sales/' + selected.value.id + '/decisions', 'POST', decision)
    dialog.value = false
    ElMessage.success('审核结果已保存')
    await load()
  } catch (e) {
    ElMessage.error((e as Error).message)
  } finally {
    busy.value = false
  }
}
onMounted(load)
</script>
<template>
  <section>
    <PageHeading title="售后管理" description="认真处理每一次申请，让客户服务有据可查。">
      <el-button :loading="loading" @click="load">刷新进度</el-button>
    </PageHeading>
    <LoadError :message="error" @retry="load" />
    <el-card class="table-card">
      <div class="table-toolbar">
        <el-select
          v-model="status"
          placeholder="全部售后状态"
          clearable
          aria-label="售后状态"
          @change="page = 1"
        >
          <el-option
            v-for="s in ['APPLIED', 'REFUNDED', 'REJECTED']"
            :key="s"
            :label="label(s)"
            :value="s"
          />
        </el-select>
        <span class="toolbar-count">共 {{ filtered.length }} 条售后记录</span>
      </div>
      <el-table v-loading="loading" :data="rows" stripe>
        <el-table-column label="售后 / 订单" width="160">
          <template #default="{ row }">
            <strong>售后 #{{ row.id }}</strong>
            <div class="cell-sub">订单号 {{ row.orderId }}</div>
          </template>
        </el-table-column>
        <el-table-column label="申请内容" min-width="240">
          <template #default="{ row }">
            <strong>整单退款</strong>
            <div class="cell-sub">{{ row.reason }}</div>
          </template>
        </el-table-column>
        <el-table-column label="处理状态" min-width="160">
          <template #default="{ row }">
            <el-tag
              :type="
                row.status === 'REFUNDED'
                  ? 'success'
                  : row.status === 'REJECTED'
                    ? 'info'
                    : 'warning'
              "
            >
              {{ label(row.status) }}
            </el-tag>
            <div class="cell-sub">{{ row.decisionReason }}</div>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="240" fixed="right">
          <template #default="{ row }">
            <el-button v-if="row.status === 'APPLIED'" type="primary" link @click="open(row)">
              审核申请
            </el-button>
            <span v-else class="cell-sub">已处理</span>
          </template>
        </el-table-column>
        <template #empty><el-empty description="暂无售后申请" /></template>
      </el-table>
      <div class="table-pagination">
        <span>售后申请期间会暂停订单履约</span>
        <el-pagination
          v-model:current-page="page"
          :total="filtered.length"
          :page-size="10"
          layout="prev, pager, next"
        />
      </div>
    </el-card>
    <el-dialog v-model="dialog" title="审核售后申请" width="520px" :close-on-click-modal="false">
      <p class="dialog-note">订单号 {{ selected?.orderId }} · {{ selected?.reason }}</p>
      <el-form label-width="100px">
        <el-form-item label="审核结果">
          <el-select v-model="decision.approve">
            <el-option :value="true" label="批准申请" />
            <el-option :value="false" label="拒绝申请" />
          </el-select>
        </el-form-item>
        <el-form-item label="审核理由" required>
          <el-input
            v-model="decision.reason"
            type="textarea"
            :rows="3"
            maxlength="500"
            placeholder="请填写清晰的处理理由"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">取消</el-button>
        <el-button type="primary" :loading="busy" @click="decide">确认审核</el-button>
      </template>
    </el-dialog>
  </section>
</template>
