// 为截图准备一条"已妥投"订单：下单 → 付款 → 商家发货 → 物流登记四段节点。
// 用法：node scripts/qa-round2-seed.mjs
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'

const BASE = process.argv[2] || 'http://localhost:8080'
const ADDRESS = '浙江省杭州市西湖区测试路 1 号虚构收货点（收件人：测试顾客张三）'

class S {
  constructor() {
    this.cookies = new Map()
    this.csrf = ''
  }
  keep(res) {
    for (const l of res.headers.getSetCookie?.() || []) {
      const [p] = l.split(';')
      const i = p.indexOf('=')
      this.cookies.set(p.slice(0, i), p.slice(i + 1))
    }
  }
  h(extra = {}) {
    return { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '), ...extra }
  }
  async req(method, path, body, key) {
    const headers = this.h({ 'x-xsrf-token': this.csrf })
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (key) headers['idempotency-key'] = key
    const r = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    this.keep(r)
    const text = await r.text()
    let json
    try {
      json = JSON.parse(text)
    } catch {
      json = undefined
    }
    return { status: r.status, json, text }
  }
  async login(user, password) {
    this.csrf = (await this.req('GET', '/session')).json.csrfToken
    const r = await fetch(BASE + '/login', {
      method: 'POST',
      headers: this.h({ 'content-type': 'application/x-www-form-urlencoded', 'x-xsrf-token': this.csrf }),
      body: `username=${user}&password=${password}`,
    })
    this.keep(r)
    this.csrf = (await this.req('GET', '/session')).json.csrfToken
    return r.status
  }
}

const customer = new S()
const merchant = new S()
const logistics = new S()
await customer.login('customer', 'customer123')
await merchant.login('merchant', 'merchant123')
await logistics.login('logistics', 'logistics123')

const products = (await customer.req('GET', '/products')).json
const target = products.filter((p) => p.available >= 2).sort((a, b) => b.available - a.available)[0]
const order = await customer.req(
  'POST',
  '/orders',
  { items: [{ productId: target.id, quantity: 1, expectedPriceCents: target.priceCents }], address: ADDRESS },
  `qa-r2-seed-${randomUUID()}`,
)
const id = order.json.id
const pay = await customer.req('POST', `/orders/${id}/payments`, undefined, `qa-r2-seed-pay-${randomUUID()}`)
await customer.req('POST', `/mock/checkout/${pay.json.id}/complete`, { success: true }, `qa-r2-seed-c-${randomUUID()}`)
const ship = await merchant.req('POST', `/admin/orders/${id}/shipments`, undefined, `qa-r2-seed-ship-${randomUUID()}`)
for (const [status, location] of [
  ['PICKED_UP', '杭州市西湖区虚构揽收点'],
  ['IN_TRANSIT', '杭州转运中心'],
  ['OUT_FOR_DELIVERY', '杭州西湖区虚构配送站'],
  ['DELIVERED', '课程测试驿站'],
]) {
  const r = await logistics.req('POST', `/logistics/orders/${id}/tracking`, { status, location }, `qa-r2-seed-tr-${randomUUID()}`)
  console.log(status, r.status, r.json?.code || '')
  await new Promise((r2) => setTimeout(r2, 400))
}
const final = await customer.req('GET', `/orders/${id}`)
console.log(JSON.stringify({ order: id, status: final.json.status, trackingNo: final.json.trackingNo, product: target.name }))
writeFileSync(new URL('../.qa-last-order', import.meta.url), String(id))
