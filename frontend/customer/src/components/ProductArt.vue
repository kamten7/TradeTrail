<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { productImageSource } from '../platform/android-http'

const props = defineProps<{ name: string; productId?: number; imageKey?: string | null }>()
const source = ref('')
watch(
  () => [props.productId, props.imageKey] as const,
  async ([id, key], _, onCleanup) => {
    source.value = ''
    if (!id || !key) return
    let current = true
    onCleanup(() => {
      current = false
    })
    try {
      const image = await productImageSource(id)
      if (current) source.value = image
    } catch {
      // 存储暂不可用时继续显示类目占位图。
    }
  },
  { immediate: true },
)
const shape = computed(() => {
  if (/杯|壶|陶瓷/.test(props.name)) return 'cup'
  if (/袋|包/.test(props.name)) return 'bag'
  if (/本|纸|笔记/.test(props.name)) return 'paper'
  return 'parcel'
})
</script>

<template>
  <div class="product-art" :class="'product-art--' + shape" aria-hidden="true">
    <img
      v-if="source"
      :src="source"
      alt=""
      class="product-photo"
      loading="lazy"
      @error="source = ''"
    />
    <span v-else class="product-art-shape"></span>
  </div>
</template>

<style scoped>
.product-art {
  position: relative;
}
.product-photo {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
