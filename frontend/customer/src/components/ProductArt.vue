<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ name: string }>()
const shape = computed(() => {
  if (/杯|壶|陶瓷/.test(props.name)) return 'cup'
  if (/袋|包/.test(props.name)) return 'bag'
  if (/本|纸|笔记/.test(props.name)) return 'paper'
  return 'parcel'
})
</script>

<template>
  <div class="product-art" :class="'product-art--' + shape" aria-hidden="true">
    <span class="product-art-shape"></span>
  </div>
</template>
