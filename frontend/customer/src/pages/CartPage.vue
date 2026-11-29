<script setup lang="ts">
// 结算前重新获取服务端报价，避免页面缓存价格成为成交依据。
import { onMounted, ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { showFailToast } from 'vant'
import { api, ApiError, money, type CartItem, type Product } from '../api'
import { confirmAction } from '../platform/navigation'
import {
  clearCheckout,
  findCompletedCheckout,
  hasPendingCheckout,
  rememberCheckout,
} from '../platform/checkout-recovery'
import { useCartStore } from '../stores/cart'
import { useSessionStore } from '../stores/session'
const cart = useCartStore()
const auth = useSessionStore()
const router = useRouter()
const products = ref<Product[]>([])
const address = ref('')
const error = ref('')
const busy = ref(false)
const loading = ref(true)
const pendingCheckout = ref(false)
const recoveredOrder = ref<number>()
const swipedItem = ref<number>()
const total = computed(() => cart.quotes.reduce((sum, q) => sum + q.subtotalCents, 0))
const name = (id: number) =>
  cart.quotes.find((p) => p.productId === id)?.productName ||
  products.value.find((p) => p.id === id)?.name ||
  '商品 #' + id
async function load() {
  loading.value = true
  error.value = ''
  try {
    pendingCheckout.value = await hasPendingCheckout(auth.user)
    if (pendingCheckout.value) {
      const order = await findCompletedCheckout(auth.user)
      recoveredOrder.value = order?.id
      pendingCheckout.value = !order
    }
    await cart.refresh()
    products.value = await api('/products')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    loading.value = false
  }
}
async function update(item: CartItem) {
  if (busy.value) return
  busy.value = true
  try {
    await api('/cart/items/' + item.id, 'PUT', { quantity: item.quantity, selected: item.selected })
    await cart.refresh()
  } catch (e) {
    showFailToast((e as Error).message)
    await load()
  } finally {
    busy.value = false
  }
}
async function remove(item: CartItem) {
  try {
    await confirmAction({ title: '移除商品', message: '确定将这件商品移出购物车？' })
  } catch {
    return
  }
  busy.value = true
  try {
    await api('/cart/items/' + item.id, 'DELETE')
    await load()
  } catch (e) {
    showFailToast((e as Error).message)
  } finally {
    busy.value = false
  }
}
async function checkout() {
  if (busy.value) return
  if (!address.value.trim()) {
    showFailToast('请填写完整收货信息')
    return
  }
  busy.value = true
  error.value = ''
  const user = auth.user
  try {
    if (await hasPendingCheckout(user)) {
      const order = await findCompletedCheckout(user)
      if (order) {
        await router.push('/orders')
        return
      }
    }
    await api(
      '/cart/checkout',
      'POST',
      {
        address: address.value,
        items: cart.quotes.map((q) => ({
          productId: q.productId,
          quantity: q.quantity,
          expectedPriceCents: q.unitPriceCents,
        })),
      },
      (key, storageKey) => rememberCheckout(user, key, storageKey),
    )
    await clearCheckout(user)
    await router.push('/orders')
  } catch (e) {
    error.value = (e as Error).message
    if (
      e instanceof ApiError &&
      [
        'CART_CHANGED',
        'PRICE_CHANGED',
        'INVALID_REQUEST',
        'PRODUCT_UNAVAILABLE',
        'OUT_OF_STOCK',
        'INVALID_ORDER',
      ].includes(e.code)
    ) {
      await clearCheckout(user)
      await cart.refresh().catch(() => {})
    }
    pendingCheckout.value = await hasPendingCheckout(user)
  } finally {
    busy.value = false
  }
}
onMounted(load)
</script>
<template>
  <section>
    <div class="section-title">
      <div>
        <h1>我的购物车</h1>
      </div>
      <van-button size="small" plain @click="load" :loading="loading">刷新</van-button>
    </div>
    <div v-if="recoveredOrder" class="checkout-recovery" role="status">
      订单 #{{ recoveredOrder }} 已提交。
      <RouterLink to="/orders">查看订单</RouterLink>
    </div>
    <div v-else-if="pendingCheckout" class="checkout-recovery" role="status">
      上次提交结果待确认。请先查看订单；继续重试时，使用原商品、数量和收货信息。
      <RouterLink to="/orders">查看订单</RouterLink>
    </div>
    <div v-if="error" class="error-panel" role="alert">
      <p>{{ error }}</p>
      <van-button size="small" @click="load">重试</van-button>
    </div>
    <van-skeleton v-if="loading" title :row="5" />
    <van-empty v-else-if="!cart.items.length" description="购物车还是空的">
      <van-button type="primary" to="/products">去逛逛好物</van-button>
    </van-empty>
    <div v-else class="cart-layout">
      <div>
        <van-swipe-cell
          v-for="item in cart.items"
          :key="item.id"
          :disabled="busy"
          class="cart-swipe"
          @open="swipedItem = item.id"
          @close="swipedItem === item.id && (swipedItem = undefined)"
        >
          <article class="cart-item">
            <van-checkbox
              v-model="item.selected"
              :aria-label="'选择 ' + name(item.productId)"
              :disabled="busy"
              @change="update(item)"
            />
            <div class="cart-item-art"><van-icon name="goods-collect-o" size="28" /></div>
            <div class="cart-item-main">
              <h3>{{ name(item.productId) }}</h3>
              <div class="row">
                <span class="muted">数量</span>
                <van-stepper
                  v-model="item.quantity"
                  :min="1"
                  :max="10000"
                  :disabled="busy"
                  @change="update(item)"
                />
              </div>
              <div class="row cart-item-actions">
                <small class="muted">{{ item.selected ? '已选择' : '未选择' }}</small>
                <van-button size="small" plain :disabled="busy" @click="remove(item)">
                  移除
                </van-button>
              </div>
            </div>
          </article>
          <template #right>
            <van-button
              square
              type="danger"
              class="swipe-remove"
              :disabled="busy"
              :tabindex="swipedItem === item.id ? 0 : -1"
              :aria-hidden="swipedItem !== item.id"
              @click="remove(item)"
            >
              移除商品
            </van-button>
          </template>
        </van-swipe-cell>
      </div>
      <section class="checkout-card">
        <h2>确认结算</h2>
        <div v-for="q in cart.quotes" :key="q.productId" class="checkout-line">
          <div class="row">
            <span>{{ q.productName }} × {{ q.quantity }}</span>
            <strong>{{ money(q.subtotalCents) }}</strong>
          </div>
          <van-tag v-if="!q.available" type="warning">当前库存不足或已下架</van-tag>
        </div>
        <label class="checkout-address" for="address">收货信息</label>
        <van-field
          id="address"
          v-model="address"
          type="textarea"
          maxlength="500"
          rows="3"
          autosize
          placeholder="请填写收货人、联系电话和详细地址"
          show-word-limit
        />
        <div class="checkout-total row">
          <span>本次应付</span>
          <strong class="product-price">{{ money(total) }}</strong>
        </div>
        <van-button
          type="primary"
          block
          :loading="busy"
          :disabled="!cart.quotes.length || cart.quotes.some((q) => !q.available)"
          @click="checkout"
        >
          确认下单
        </van-button>
        <p class="cell-sub muted">下单前会再次核对价格与库存。</p>
      </section>
    </div>
  </section>
</template>
