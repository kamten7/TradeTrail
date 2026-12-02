<script setup lang="ts">
// 发货操作依据服务端订单状态与售后冻结结果。
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { api, label, localTime, money, type Order, type ShipmentDetail } from '../api'
import PageHeading from '../components/PageHeading.vue'
import LoadError from '../components/LoadError.vue'
const orders = ref<Order[]>([])
const error = ref('')
const loading = ref(true)
const busy = ref(false)
const search = ref('')
const status = ref('')
const page = ref(1)
const selected = ref<Order>()
const trackingVisible = ref(false)
const trackingLoading = ref(false)
const trackingError = ref('')
const detail = ref<ShipmentDetail>()
let trackingRequest = 0
const filtered = computed(() => {
  const query = search.value.trim().toLowerCase()
  const orderNumber = query.replace(/^#\s*/, '')
  return orders.value.filter(
    (o) =>
      (!query ||
        String(o.id) === orderNumber ||
        o.customer.toLowerCase().includes(query) ||
        o.trackingNo?.toLowerCase().includes(query)) &&
      (!status.value || o.status === status.value),
  )
})
const rows = computed(() => filtered.value.slice((page.value - 1) * 10, page.value * 10))
async function load() {
  loading.value = true
  error.value = ''
  try {
    orders.value = await api('/admin/orders')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    loading.value = false
  }
}
async function showTracking(o: Order) {
  const request = ++trackingRequest
  selected.value = o
  trackingError.value = ''
  trackingLoading.value = true
  detail.value = undefined
  trackingVisible.value = true
  try {
    const shipment = await api<ShipmentDetail>('/admin/orders/' + o.id + '/shipment')
    if (request === trackingRequest) detail.value = shipment
  } catch (e) {
    if (request === trackingRequest) trackingError.value = (e as Error).message
  } finally {
    if (request === trackingRequest) trackingLoading.value = false
  }
}
async function ship(o: Order) {
  try {
    await ElMessageBox.confirm(
      '确认订单号 ' + o.id + ' 的商品已备齐？确认后将生成物流运单。',
      '发货确认',
      { confirmButtonText: '确认发货', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  busy.value = true
  try {
    const shipped = await api<Order>('/admin/orders/' + o.id + '/shipments', 'POST')
    orders.value = orders.value.map((order) => (order.id === shipped.id ? shipped : order))
    ElMessage.success('已发货，运单已生成')
    void showTracking(shipped)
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
    <PageHeading title="订单履约" description="按订单号查找订单、发货和查看物流。">
      <el-button :loading="loading" @click="load">刷新订单</el-button>
    </PageHeading>
    <LoadError :message="error" @retry="load" />
    <el-card class="table-card">
      <div class="table-toolbar">
        <el-input
          v-model="search"
          placeholder="搜索订单号 / 运单号 / 客户"
          clearable
          aria-label="搜索订单"
          @input="page = 1"
        />
        <el-select
          v-model="status"
          placeholder="全部状态"
          clearable
          aria-label="订单状态"
          @change="page = 1"
        >
          <el-option
            v-for="s in [
              'PENDING_PAYMENT',
              'AWAITING_SHIPMENT',
              'SHIPPED',
              'COMPLETED',
              'CLOSED_UNPAID',
              'CLOSED_REFUNDED',
            ]"
            :key="s"
            :label="label(s)"
            :value="s"
          />
        </el-select>
        <span class="toolbar-count">共 {{ filtered.length }} 笔订单</span>
      </div>
      <el-table v-loading="loading" :data="rows" stripe>
        <el-table-column label="订单 / 客户" min-width="180">
          <template #default="{ row }">
            <strong>订单号 {{ row.id }}</strong>
            <div class="cell-sub">{{ row.customer }}</div>
          </template>
        </el-table-column>
        <el-table-column label="订单商品" min-width="200">
          <template #default="{ row }">
            <div v-for="item in row.items" :key="item.productId">
              {{ item.productName }} × {{ item.quantity }}
            </div>
          </template>
        </el-table-column>
        <el-table-column label="收货信息" min-width="240">
          <template #default="{ row }">
            {{ row.address }}
          </template>
        </el-table-column>
        <el-table-column label="物流运单号" min-width="230">
          <template #default="{ row }">
            <span v-if="row.trackingNo" class="tracking-number">{{ row.trackingNo }}</span>
            <span v-else class="cell-sub">未生成</span>
          </template>
        </el-table-column>
        <el-table-column label="金额" width="120" align="right">
          <template #default="{ row }">
            <span class="price">{{ money(row.totalCents) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" min-width="164">
          <template #default="{ row }">
            <el-tag
              :type="
                row.status === 'COMPLETED'
                  ? 'success'
                  : row.status === 'AWAITING_SHIPMENT'
                    ? 'warning'
                    : 'info'
              "
            >
              {{ label(row.status) }}
            </el-tag>
            <div v-if="row.fulfillmentHold" class="cell-sub">售后已暂停履约</div>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="160" fixed="right">
          <template #default="{ row }">
            <el-button
              type="primary"
              link
              :disabled="busy || row.fulfillmentHold"
              v-if="row.status === 'AWAITING_SHIPMENT'"
              @click="ship(row)"
            >
              发货
            </el-button>
            <el-button v-if="row.trackingNo" type="primary" link @click="showTracking(row)">
              查看物流
            </el-button>
          </template>
        </el-table-column>
        <template #empty><el-empty description="暂时没有符合条件的订单" /></template>
      </el-table>
      <div class="table-pagination">
        <el-pagination
          v-model:current-page="page"
          :total="filtered.length"
          :page-size="10"
          layout="prev, pager, next"
        />
      </div>
    </el-card>
    <el-dialog v-model="trackingVisible" title="物流详情" width="min(560px, calc(100vw - 32px))">
      <div v-if="selected" v-loading="trackingLoading" class="tracking-detail">
        <dl>
          <dt>订单号</dt>
          <dd>{{ selected.id }}</dd>
          <dt>物流运单号</dt>
          <dd class="tracking-number">
            {{ detail?.shipment?.trackingNo || selected.trackingNo || '未生成' }}
          </dd>
          <template v-if="detail?.shipment">
            <dt>物流状态</dt>
            <dd>
              <el-tag>{{ label(detail.shipment.status) }}</el-tag>
            </dd>
            <template v-if="detail.shipment.lastOccurredAt">
              <dt>最近更新</dt>
              <dd>{{ localTime(detail.shipment.lastOccurredAt) }}</dd>
            </template>
          </template>
        </dl>
        <LoadError :message="trackingError" @retry="showTracking(selected)" />
        <el-timeline v-if="detail?.timeline.length">
          <el-timeline-item
            v-for="node in [...detail.timeline].reverse()"
            :key="node.eventId"
            :timestamp="localTime(node.occurredAt)"
          >
            <strong>{{ label(node.status) }}</strong>
            <div>{{ node.location }}</div>
          </el-timeline-item>
        </el-timeline>
        <p v-else-if="detail" class="cell-sub">
          {{ detail.shipment ? '等待物流登记首个节点' : '此订单暂无物流运单' }}
        </p>
      </div>
      <template #footer>
        <el-button v-if="selected" :loading="trackingLoading" @click="showTracking(selected)">
          刷新物流
        </el-button>
        <el-button type="primary" @click="trackingVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.tracking-number {
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}
.tracking-detail dl {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  align-items: baseline;
  gap: 0.65rem 1rem;
  margin: 0 0 1.5rem;
}
.tracking-detail dd {
  margin: 0;
}
</style>
