// 超时关单实测：需以 --tradetrail.payment-minutes=1 --tradetrail.jobs.enabled=true
//   --tradetrail.jobs.lifecycle-delay-ms=2000 启动后端后执行。
// 用法：node scripts/qa-round2-timeout.mjs [baseUrl]

import { writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'

const BASE = process.argv[2] || 'http://localhost:8080'
const results = []

function sql(query) {
  try {
    return execFileSync(
      'docker',
      ['exec', 'tradetrail-course-mysql-1', 'mysql', '-uroot', '-plocal-course-root', '-N', '-B', '-e', `USE tradetrail_r2; ${query}`],
      { encoding: 'utf8' },
    ).trim()
  } catch {
    return ''
  }
}
function stockOf(id) {
  const [available, reserved, sold] = sql(`SELECT available,reserved,sold FROM stock WHERE product_id=${id}`).split('\t').map(Number)
  return { available, reserved, sold }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
function record(title, status, expected, actual, evidence) {
  results.push({ title, status, expected, actual, evidence })
  console.log(`[${status}] ${title}\n        期望: ${expected}\n        实测: ${actual}${evidence ? `\n        证据: ${evidence}` : ''}`)
}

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
    const s = await this.req('GET', '/session')
    this.csrf = s.json.csrfToken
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
await customer.login('customer', 'customer123')

const address = '浙江省杭州市西湖区测试路 1 号虚构收货点（收件人：测试顾客张三）'
const products = (await customer.req('GET', '/products')).json
const target = products.find((p) => p.available > 5)
const body = { items: [{ productId: target.id, quantity: 2, expectedPriceCents: target.priceCents }], address }

const before = stockOf(target.id)
const created = await customer.req('POST', '/orders', body, `qa-r2-timeout-${randomUUID()}`)
const orderId = created.json.id
record(
  '超时关单-01 下单后进入待付款',
  created.status === 201 && created.json.status === 'PENDING_PAYMENT' ? 'PASS' : 'FAIL',
  'HTTP 201 且状态 PENDING_PAYMENT',
  `HTTP ${created.status}，订单 #${orderId} 状态 ${created.json.status}，付款截止 ${created.json.payDeadline}`,
  `资金占用：可售 ${before.available}→${stockOf(target.id).available}，预留 ${before.reserved}→${stockOf(target.id).reserved}`,
)

// 30 秒后仍在付款时限内：不应被关单
await sleep(30_000)
const alive = await customer.req('GET', `/orders/${orderId}`)
record(
  '超时关单-02 时限内不被误关',
  alive.json.status === 'PENDING_PAYMENT' ? 'PASS' : 'FAIL',
  '第 30 秒仍为 PENDING_PAYMENT',
  `第 30 秒状态 ${alive.json.status}`,
)

// 等待超过 1 分钟付款时限 + 一个扫描周期
await sleep(45_000)
const closed = await customer.req('GET', `/orders/${orderId}`)
const after = stockOf(target.id)
const history = (await customer.req('GET', `/orders/${orderId}/history`)).json || []
const events = history.map((h) => `${h.fromStatus || '∅'}→${h.toStatus}:${h.event}`)
record(
  '超时关单-03 超过付款时限自动关单',
  closed.json.status === 'CLOSED_UNPAID' ? 'PASS' : 'FAIL',
  '状态 CLOSED_UNPAID',
  `第 75 秒状态 ${closed.json.status}`,
  `状态日志：${events.join('，')}`,
)
record(
  '超时关单-04 关单后库存回池',
  after.available === before.available && after.reserved === before.reserved ? 'PASS' : 'FAIL',
  `可售回到 ${before.available}、预留回到 ${before.reserved}`,
  `可售 ${after.available}、预留 ${after.reserved}、已售 ${after.sold}`,
  `预留记录状态 ${sql(`SELECT state FROM inventory_reservation WHERE order_id=${orderId}`)}`,
)
record(
  '超时关单-05 关单写入 PAY_TIMEOUT 审计',
  events.some((e) => e.includes('PAY_TIMEOUT')) ? 'PASS' : 'FAIL',
  '状态日志出现 PAY_TIMEOUT',
  events.join('，'),
)

const payClosed = await customer.req('POST', `/orders/${orderId}/payments`, undefined, `qa-r2-pay-${randomUUID()}`)
record(
  '超时关单-06 关单后不可支付',
  payClosed.status === 409 ? 'PASS' : 'FAIL',
  'HTTP 409',
  `HTTP ${payClosed.status} ${payClosed.json?.code}，当前 ${payClosed.json?.currentStatus}`,
)

const cancelClosed = await customer.req('POST', `/orders/${orderId}/cancel`, undefined, randomUUID())
record(
  '超时关单-07 关单后再次取消幂等',
  cancelClosed.status === 200 && cancelClosed.json?.status === 'CLOSED_UNPAID' ? 'PASS' : 'FAIL',
  '200 且状态 CLOSED_UNPAID',
  `HTTP ${cancelClosed.status} ${cancelClosed.json?.status}`,
)

// 临期支付：新订单在第 55 秒付款，应成功
const second = await customer.req('POST', '/orders', body, `qa-r2-timeout-${randomUUID()}`)
await sleep(55_000)
const pay = await customer.req('POST', `/orders/${second.json.id}/payments`, undefined, `qa-r2-pay-${randomUUID()}`)
const done = await customer.req('POST', `/mock/checkout/${pay.json.id}/complete`, { success: true }, `qa-r2-payc-${randomUUID()}`)
const secondState = await customer.req('GET', `/orders/${second.json.id}`)
record(
  '超时关单-08 截止前付款成功',
  secondState.json.status === 'AWAITING_SHIPMENT' ? 'PASS' : 'FAIL',
  '第 55 秒付款成功且状态 AWAITING_SHIPMENT',
  `HTTP ${done.status}，支付 ${done.json?.status}，订单 ${secondState.json.status}`,
)

writeFileSync(new URL('../docs/test/p2/timeout-results.json', import.meta.url), JSON.stringify(results, null, 2))
console.log(`\n合计 ${results.length} 项：通过 ${results.filter((r) => r.status === 'PASS').length}，失败 ${results.filter((r) => r.status === 'FAIL').length}`)
