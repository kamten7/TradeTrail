<script setup lang="ts">
// 商品页展示当前可售数据，下单时仍由服务端复核。
import { computed, onMounted, ref } from 'vue'
import { api, money, type Product } from '../api'
import ProductArt from '../components/ProductArt.vue'
import { useAddToCart } from '../stores/add-to-cart'

const { add, adding } = useAddToCart()
const products = ref<Product[]>([])
const search = ref('')
const loading = ref(true)
const error = ref('')
const filtered = computed(() =>
  products.value.filter((p) => (p.name + p.description).includes(search.value)),
)
async function load() {
  loading.value = true
  error.value = ''
  try {
    products.value = await api('/products')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    loading.value = false
  }
}
onMounted(load)
</script>
<template>
  <section>
    <div class="shop-hero">
      <div>
        <h1>
          把日常，
          <br />
          用得更顺手。
        </h1>
      </div>
      <ProductArt class="hero-art" name="陶瓷杯" />
    </div>
    <van-search v-model="search" placeholder="想找点什么？" aria-label="搜索商品" />
    <div class="section-title">
      <div>
        <h2>正在上架</h2>
      </div>
      <span class="muted">{{ filtered.length }} 件商品</span>
    </div>
    <div v-if="error" class="error-panel" role="alert">
      <p>{{ error }}</p>
      <van-button size="small" @click="load">重试</van-button>
    </div>
    <van-skeleton v-if="loading" title :row="5" />
    <van-empty v-else-if="!filtered.length" description="暂时没有符合条件的商品" />
    <div v-else class="product-grid">
      <article v-for="p in filtered" :key="p.id" class="product-card">
        <RouterLink :to="'/products/' + p.id" class="product-link">
          <ProductArt :name="p.name" :product-id="p.id" :image-key="p.imageKey" />
          <h3>{{ p.name }}</h3>
        </RouterLink>
        <div class="product-body">
          <div class="product-bottom">
            <span class="product-price">{{ money(p.priceCents) }}</span>
            <van-button
              type="primary"
              size="small"
              aria-label="加购"
              :loading="adding === p.id"
              :disabled="!!adding || p.available < 1"
              icon="plus"
              @click="add(p)"
            >
              加购
            </van-button>
          </div>
          <div class="product-stock">
            {{ p.available > 0 ? '现货 · 可售 ' + p.available + ' 件' : '暂时售罄' }}
          </div>
        </div>
      </article>
    </div>
  </section>
</template>
