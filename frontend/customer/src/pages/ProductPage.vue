<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api, money, type Product } from '../api'
import ProductArt from '../components/ProductArt.vue'
import { useAddToCart } from '../stores/add-to-cart'

const route = useRoute()
const product = ref<Product>()
const loading = ref(false)
const error = ref('')
const { add, adding } = useAddToCart()

async function load() {
  const id = String(route.params.id)
  product.value = undefined
  error.value = ''
  loading.value = true
  try {
    const result = await api<Product>('/products/' + encodeURIComponent(id))
    if (id === route.params.id) product.value = result
  } catch (cause) {
    if (id === route.params.id) error.value = (cause as Error).message
  } finally {
    if (id === route.params.id) loading.value = false
  }
}

watch(() => route.params.id, load, { immediate: true })
</script>

<template>
  <section>
    <RouterLink class="back-link" to="/products">‹ 返回商品</RouterLink>
    <van-skeleton v-if="loading" title :row="5" />
    <div v-else-if="error" class="error-panel" role="alert">
      <p>{{ error }}</p>
      <van-button size="small" @click="load">重试</van-button>
    </div>
    <article v-else-if="product" class="product-detail">
      <ProductArt :name="product.name" :product-id="product.id" :image-key="product.imageKey" />
      <div class="product-detail-copy">
        <h1>{{ product.name }}</h1>
        <p v-if="product.description">{{ product.description }}</p>
        <strong class="product-price">{{ money(product.priceCents) }}</strong>
        <p class="muted">
          {{ product.available ? '可售 ' + product.available + ' 件' : '暂时售罄' }}
        </p>
        <van-button
          type="primary"
          :loading="adding === product.id"
          :disabled="product.available < 1"
          @click="add(product)"
        >
          加入购物车
        </van-button>
      </div>
    </article>
  </section>
</template>
