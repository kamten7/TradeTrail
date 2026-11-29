import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { showFailToast, showSuccessToast } from 'vant'
import { api, type Product } from '../api'
import { useSessionStore } from './session'

export function useAddToCart() {
  const router = useRouter()
  const auth = useSessionStore()
  const adding = ref<number>()
  async function add(product: Product) {
    if (!auth.user) {
      await router.push({ path: '/login', query: { redirect: '/cart' } })
      return
    }
    if (adding.value || product.available < 1) return
    adding.value = product.id
    try {
      await api('/cart/items', 'POST', { productId: product.id, quantity: 1 })
      showSuccessToast('已加入购物车')
    } catch (error) {
      showFailToast((error as Error).message)
    } finally {
      adding.value = undefined
    }
  }
  return { add, adding }
}
