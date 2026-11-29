import { api, ApiError, type Order } from '../api'
import { isAndroid } from './android-http'
import { androidRequestKeys } from './request-key-store'

type CheckoutOrder = Order & { requestId: string }
type PendingCheckout = { requestId: string; requestStorageKey: string }
const storageKey = (user: string) => 'tradetrail:checkout:' + user

async function readCheckout(user: string): Promise<PendingCheckout | undefined> {
  if (!isAndroid || !user) return undefined
  const value = await androidRequestKeys.getItem(storageKey(user))
  return value ? (JSON.parse(value) as PendingCheckout) : undefined
}

// 保存待确认的订单请求号；地址和商品明细留在表单及服务端。
export async function rememberCheckout(user: string, requestId: string, requestStorageKey: string) {
  if (!isAndroid || !user) return
  const previous = await readCheckout(user)
  if (previous && previous.requestId !== requestId) {
    throw new ApiError(
      'CHECKOUT_PENDING',
      '上次提交尚未确认。请查看订单，或使用原明细和收货信息重试。',
    )
  }
  await androidRequestKeys.setItem(
    storageKey(user),
    JSON.stringify({ requestId, requestStorageKey }),
  )
}

export async function clearCheckout(user: string) {
  const checkout = await readCheckout(user)
  if (!checkout) return
  await androidRequestKeys.removeItem(checkout.requestStorageKey)
  await androidRequestKeys.removeItem(storageKey(user))
}

export async function hasPendingCheckout(user: string) {
  return !!(await readCheckout(user))
}

export async function findCompletedCheckout(user: string) {
  const checkout = await readCheckout(user)
  if (!checkout) return undefined
  // 恢复时查询近期订单，避免购物车已清空后引导用户再次下单。
  const orders = await api<CheckoutOrder[]>('/orders?page=0&size=100')
  const order = orders.find((item) => item.requestId === checkout.requestId)
  if (order) await clearCheckout(user)
  return order
}
