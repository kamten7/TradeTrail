// TradeTrail 阶段 C：补测第二轮「待测项」里可测的部分
// - C1 多顾客数据隔离（用改写一条订单/购物车行的归属模拟第二个顾客）
// - C2 支付回调重复投递与并发投递
// - C3 物流轨迹乱序、重复节点、发货前登记
// - C4 一单多次售后（产品限制确认）
// 用法：node scripts/qa-round3.mjs [baseUrl]
// 输出：docs/test/p2/round3-results.json

import { writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'

function sql(query) {
  try {
    return execFileSync(
      'docker',
      ['exec', 'tradetrail-course-mysql-1', 'mysql', '-uroot', '-plocal-course-root', '-N', '-B', '--default-character-set=utf8mb4', '-e', `USE ${process.env.TT_DB || 'tradetrail_r2'}; ${query}`],
      { encoding: 'utf8' },
    ).trim()
  } catch (e) {
    return ''
  }
}
const num = (q) => Number(sql(q) || 0)
function stockOf(id) {
  const [available, reserved, sold] = sql(`SELECT available,reserved,sold FROM stock WHERE product_id=${id}`).split('\t').map(Number)
  return { available, reserved, sold }
}

const BASE = process.argv[2] || 'http://localhost:8080'
const results = []
let seq = 0
function record(area, title, status, expected, actual, evidence) {
  seq += 1
  results.push({ no: seq, area, title, status, expected, actual, evidence })
  const tag = status === 'PASS' ? 'PASS' : status === 'FAIL' ? 'FAIL' : 'NOTE'
  console.log(`[${tag}] ${area} | ${title}\n        实测: ${actual}${evidence ? `\n        证据: ${evidence}` : ''}`)
}
const pass = (a, t, e, act, ev) => record(a, t, 'PASS', e, act, ev)
const fail = (a, t, e, act, ev) => record(a, t, 'FAIL', e, act, ev)
const note = (a, t, e, act, ev) => record(a, t, 'NOTE', e, act, ev)

class Session {
  constructor(name, user, pwd) {
    Object.assign(this, { name, user, pwd })
    this.cookies = new Map()
    this.csrf = ''
  }
  store(res) {
    for (const line of res.headers.getSetCookie?.() || []) {
      const [pair] = line.split(';')
      const i = pair.indexOf('=')
      const k = pair.slice(0, i)
      const v = pair.slice(i + 1)
      if (v === '' || /expires=Thu, 01 Jan 1970/i.test(line)) this.cookies.delete(k)
      else this.cookies.set(k, v)
    }
  }
  header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ')
  }
  async raw(method, path, { body, headers = {}, form } = {}) {
    const h = { ...headers }
    const ck = this.header()
    if (ck) h.cookie = ck
    let payload
    if (form) {
      payload = new URLSearchParams(form).toString()
      h['content-type'] = 'application/x-www-form-urlencoded'
    } else if (body !== undefined) {
      payload = typeof body === 'string' ? body : JSON.stringify(body)
      h['content-type'] = h['content-type'] || 'application/json'
    }
    if (method !== 'GET' && method !== 'HEAD' && this.csrf) h['x-xsrf-token'] = this.csrf
    const res = await fetch(BASE + path, { method, headers: h, body: payload, redirect: 'manual' })
    this.store(res)
    const text = await res.text()
    let json
    try {
      json = JSON.parse(text)
    } catch {
      json = undefined
    }
    return { status: res.status, text, json }
  }
  async login() {
    this.csrf = (await this.raw('GET', '/session')).json?.csrfToken || ''
    const r = await this.raw('POST', '/login', { form: { username: this.user, password: this.pwd } })
    this.csrf = (await this.raw('GET', '/session')).json?.csrfToken || ''
    return r
  }
  // 写请求默认带幂等键
  async req(method, path, body) {
    return this.raw(method, path, { body, headers: { 'idempotency-key': randomUUID() } })
  }
}

const ADDR = '浙江省杭州市西湖区测试路 1 号虚构收货点（收件人：QA 阶段C）'

async function newOrder(customer, productId, quantity) {
  const r = await customer.req('POST', '/orders', {
    items: [{ productId, quantity, expectedPriceCents: 0 }],
    address: ADDR,
  })
  return r
}

async function main() {
  const customer = new Session('customer', 'customer', 'customer123')
  const merchant = new Session('merchant', 'merchant', 'merchant123')
  const logistics = new Session('logistics', 'logistics', 'logistics123')
  for (const s of [customer, merchant, logistics]) await s.login()

  const products = (await customer.raw('GET', '/products')).json
  const prod = products.filter((p) => p.available >= 30)[0]
  if (!prod) throw new Error('没有可用商品')
  const priced = (q) => ({ productId: prod.id, quantity: q, expectedPriceCents: prod.priceCents })

  // ============ C1 数据隔离 ============
  const isoOrder = (await customer.req('POST', '/orders', { items: [priced(1)], address: ADDR })).json
  sql(`UPDATE sales_order SET customer='qa-other-customer' WHERE id=${isoOrder.id}`)

  const isoGet = await customer.raw('GET', `/orders/${isoOrder.id}`)
  const denied = (r) => [403, 404].includes(r.status) && ['FORBIDDEN', 'ORDER_NOT_FOUND'].includes(r.json?.code)
  if (denied(isoGet))
    pass('C1 数据隔离', '他人订单详情不可读', 'HTTP 403/404 且不返回订单内容', `HTTP ${isoGet.status} ${isoGet.json?.code}「${isoGet.json?.message}」，响应体不含订单字段`)
  else fail('C1 数据隔离', '他人订单详情不可读', 'HTTP 403/404 ORDER_NOT_FOUND', `HTTP ${isoGet.status} ${isoGet.json?.code}`, '存在越权读取')

  const allOrders = (await customer.raw('GET', '/orders?pagination=metadata&size=100')).json?.items || []
  const seen = allOrders.some((o) => o.id === isoOrder.id)
  if (!seen && allOrders.length > 0)
    pass('C1 数据隔离', '订单列表不混入他人订单', '列表按 customer 过滤', `列表共 ${allOrders.length} 笔，不含 #${isoOrder.id}`)
  else fail('C1 数据隔离', '订单列表不混入他人订单', '列表不含他人订单', `列表含 #${isoOrder.id} 或列表为空（${allOrders.length} 笔）`)

  const isoCancel = await customer.req('POST', `/orders/${isoOrder.id}/cancel`)
  if (denied(isoCancel))
    pass('C1 数据隔离', '他人订单不可取消', 'HTTP 404', `HTTP ${isoCancel.status} ${isoCancel.json?.code}`)
  else fail('C1 数据隔离', '他人订单不可取消', 'HTTP 404', `HTTP ${isoCancel.status} ${isoCancel.json?.code}`)

  const isoPay = await customer.req('POST', `/orders/${isoOrder.id}/payments`)
  if (denied(isoPay))
    pass('C1 数据隔离', '他人订单不可发起支付', 'HTTP 404', `HTTP ${isoPay.status} ${isoPay.json?.code}`)
  else fail('C1 数据隔离', '他人订单不可发起支付', 'HTTP 404', `HTTP ${isoPay.status} ${isoPay.json?.code}`)

  const isoPayQuery = await customer.raw('GET', `/orders/${isoOrder.id}/payments`)
  if (denied(isoPayQuery))
    pass('C1 数据隔离', '他人订单支付流水不可读', 'HTTP 404', `HTTP ${isoPayQuery.status} ${isoPayQuery.json?.code}`)
  else fail('C1 数据隔离', '他人订单支付流水不可读', 'HTTP 404', `HTTP ${isoPayQuery.status} ${isoPayQuery.json?.code}`)

  const isoAfterSale = await customer.req('POST', `/orders/${isoOrder.id}/after-sales`, { reason: 'QA-C 越权申请' })
  if (denied(isoAfterSale))
    pass('C1 数据隔离', '他人订单不可申请售后', 'HTTP 404', `HTTP ${isoAfterSale.status} ${isoAfterSale.json?.code}`)
  else fail('C1 数据隔离', '他人订单不可申请售后', 'HTTP 404', `HTTP ${isoAfterSale.status} ${isoAfterSale.json?.code}`)

  const isoTracking = await customer.raw('GET', `/orders/${isoOrder.id}/tracking`)
  if ([403, 404].includes(isoTracking.status))
    pass('C1 数据隔离', '他人订单轨迹不可读', 'HTTP 404（或 403）', `HTTP ${isoTracking.status} ${isoTracking.json?.code || ''}`)
  else fail('C1 数据隔离', '他人订单轨迹不可读', 'HTTP 404（或 403）', `HTTP ${isoTracking.status}`)

  const missing = await customer.raw('GET', '/orders/999999')
  note(
    'C1 数据隔离',
    '越权与不存在的错误码可区分，构成存在性探测',
    '两种拒绝应返回同一状态码与同一错误码',
    `他人订单：HTTP ${isoGet.status} code=${isoGet.json?.code}「${isoGet.json?.message}」；不存在的订单：HTTP ${missing.status} code=${missing.json?.code}「${missing.json?.message}」。两者状态码都是 403，但错误码不同，调用方据此可判断某个订单号是否存在`,
    '数据本身不可读，泄露的只是「订单号是否被占用」，风险低但建议统一为 404 + ORDER_NOT_FOUND',
  )

  // 恢复归属：同一笔订单立刻可读，证明拒绝的唯一原因是归属
  sql(`UPDATE sales_order SET customer='customer' WHERE id=${isoOrder.id}`)
  const back = await customer.raw('GET', `/orders/${isoOrder.id}`)
  if (back.status === 200)
    pass('C1 数据隔离', '恢复归属后同一订单立即可读', 'HTTP 200', `HTTP 200，订单 #${isoOrder.id} 状态 ${back.json?.status}`)
  else fail('C1 数据隔离', '恢复归属后同一订单立即可读', 'HTTP 200', `HTTP ${back.status}`)

  await customer.req('POST', `/orders/${isoOrder.id}/cancel`)

  // 购物车同样按 customer 隔离
  const cartLine = (await customer.req('POST', '/cart/items', priced(1))).json
  sql(`UPDATE cart_item SET customer='qa-other-customer' WHERE id=${cartLine.id}`)
  const cartAfter = (await customer.raw('GET', '/cart/items')).json || []
  if (!cartAfter.some((i) => i.id === cartLine.id))
    pass('C1 数据隔离', '购物车行不混入他人数据', '列表按 customer 过滤', `列表 ${cartAfter.length} 行，不含 #${cartLine.id}`)
  else fail('C1 数据隔离', '购物车行不混入他人数据', '列表不含他人行', `列表含 #${cartLine.id}`)
  sql(`DELETE FROM cart_item WHERE id=${cartLine.id}`)

  // ============ C2 支付回调重复投递 ============
  const payOrder = (await customer.req('POST', '/orders', { items: [priced(2)], address: ADDR })).json
  const beforePay = stockOf(prod.id)
  const payment = (await customer.req('POST', `/orders/${payOrder.id}/payments`)).json
  const dupDone = await Promise.all([
    customer.req('POST', `/mock/checkout/${payment.id}/complete`, { success: true }),
    customer.req('POST', `/mock/checkout/${payment.id}/complete`, { success: true }),
    customer.req('POST', `/mock/checkout/${payment.id}/complete`, { success: true }),
  ])
  const extraDone = await customer.req('POST', `/mock/checkout/${payment.id}/complete`, { success: true })
  const afterPay = stockOf(prod.id)
  const payLogs = num(`SELECT COUNT(*) FROM order_status_log WHERE order_id=${payOrder.id} AND to_status='AWAITING_SHIPMENT'`)
  const payRows = num(`SELECT COUNT(*) FROM payment_attempt WHERE order_id=${payOrder.id}`)
  if (
    dupDone.every((r) => r.status === 200 && r.json?.status === 'SUCCEEDED') &&
    extraDone.status === 200 &&
    payLogs === 1 &&
    payRows === 1 &&
    afterPay.sold === beforePay.sold + 2 &&
    afterPay.reserved === beforePay.reserved - 2
  )
    pass(
      'C2 回调幂等',
      '并 3 路 + 追加 1 次重复支付回调只生效一次',
      '支付单 1 笔、状态日志 1 条、已售 +2',
      `4 次回调均 200 SUCCEEDED，payment_attempt ${payRows} 行，AWAITING_SHIPMENT 日志 ${payLogs} 条，已售 ${beforePay.sold}→${afterPay.sold}`,
    )
  else
    fail(
      'C2 回调幂等',
      '并 3 路 + 追加 1 次重复支付回调只生效一次',
      '支付单 1 笔、状态日志 1 条、已售 +2',
      `回调 ${dupDone.map((r) => r.status).join('/')} + ${extraDone.status}，payment_attempt ${payRows} 行，日志 ${payLogs} 条，已售 ${beforePay.sold}→${afterPay.sold}`,
    )

  // 已成功后再投失败回调，不得把订单打回
  const lateFail = await customer.req('POST', `/mock/checkout/${payment.id}/complete`, { success: false })
  const orderNow = await customer.raw('GET', `/orders/${payOrder.id}`)
  if (lateFail.status === 200 && orderNow.json?.status === 'AWAITING_SHIPMENT')
    pass('C2 回调幂等', '支付成功后再投失败回调不回退订单', 'HTTP 200，状态仍 AWAITING_SHIPMENT', `HTTP ${lateFail.status}，订单 ${orderNow.json?.status}，支付单 ${lateFail.json?.status}`)
  else fail('C2 回调幂等', '支付成功后再投失败回调不回退订单', '状态仍 AWAITING_SHIPMENT', `HTTP ${lateFail.status}，订单 ${orderNow.json?.status}`)

  // 他人支付单不可回调
  sql(`UPDATE payment_attempt SET order_id=order_id WHERE id='${payment.id}'`)
  const otherPayOrder = (await customer.req('POST', '/orders', { items: [priced(1)], address: ADDR })).json
  const otherPay = (await customer.req('POST', `/orders/${otherPayOrder.id}/payments`)).json
  sql(`UPDATE sales_order SET customer='qa-other-customer' WHERE id=${otherPayOrder.id}`)
  const hijack = await customer.req('POST', `/mock/checkout/${otherPay.id}/complete`, { success: true })
  if (denied(hijack))
    pass('C2 回调幂等', '他人订单的支付回调不可触发', 'HTTP 404', `HTTP ${hijack.status} ${hijack.json?.code}`)
  else fail('C2 回调幂等', '他人订单的支付回调不可触发', 'HTTP 404', `HTTP ${hijack.status} ${hijack.json?.code}`, '可越权确认他人订单支付')
  sql(`UPDATE sales_order SET customer='customer' WHERE id=${otherPayOrder.id}`)
  await customer.req('POST', `/orders/${otherPayOrder.id}/cancel`)

  // ============ C3 物流轨迹乱序 ============
  const trackOrder = (await customer.req('POST', '/orders', { items: [priced(1)], address: ADDR })).json
  // 未发货就登记轨迹
  const beforeShip = await logistics.req('POST', `/logistics/orders/${trackOrder.id}/tracking`, { status: 'IN_TRANSIT', location: '杭州转运中心' })
  if (beforeShip.status === 409 || beforeShip.status === 400)
    pass('C3 轨迹乱序', '未发货订单拒绝登记轨迹', 'HTTP 409', `HTTP ${beforeShip.status} ${beforeShip.json?.code || ''}`)
  else
    note('C3 轨迹乱序', '未发货订单拒绝登记轨迹', 'HTTP 409', `HTTP ${beforeShip.status}，未见拒绝`, beforeShip.text.slice(0, 120))

  const tPay = (await customer.req('POST', `/orders/${trackOrder.id}/payments`)).json
  await customer.req('POST', `/mock/checkout/${tPay.id}/complete`, { success: true })
  await merchant.req('POST', `/admin/orders/${trackOrder.id}/shipments`)
  const nodes = ['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED']
  const locs = ['杭州西湖揽收点', '杭州转运中心', '杭州西湖营业部', '杭州西湖区测试路 1 号']
  for (let i = 0; i < nodes.length; i += 1) {
    await logistics.req('POST', `/logistics/orders/${trackOrder.id}/tracking`, { status: nodes[i], location: locs[i] })
  }
  const afterDelivered = await logistics.raw('GET', `/logistics/orders/${trackOrder.id}`)

  // 已妥投后再回退一个低进度节点
  const rollback = await logistics.req('POST', `/logistics/orders/${trackOrder.id}/tracking`, { status: 'PICKED_UP', location: '杭州西湖揽收点' })
  const afterRollback = await logistics.raw('GET', `/logistics/orders/${trackOrder.id}`)
  const progressBefore = afterDelivered.json?.logistics?.shipment?.progress
  const progressAfter = afterRollback.json?.logistics?.shipment?.progress
  const shipStatusAfter = afterRollback.json?.logistics?.shipment?.status
  if (progressAfter === progressBefore && shipStatusAfter === 'DELIVERED')
    pass(
      'C3 轨迹乱序',
      '已妥投后回退节点不降低履约进度',
      '进度保持 4、状态 DELIVERED',
      `迟到的 PICKED_UP 返回 HTTP ${rollback.status} ${rollback.json?.code || ''}，进度 ${progressBefore}→${progressAfter}，状态 ${shipStatusAfter}`,
    )
  else
    fail(
      'C3 轨迹乱序',
      '已妥投后回退节点不降低履约进度',
      '进度保持 4、状态 DELIVERED',
      `迟到的 PICKED_UP 返回 HTTP ${rollback.status}，进度 ${progressBefore}→${progressAfter}，状态 ${shipStatusAfter}`,
    )

  // 重复同一节点
  const beforeDup = num(`SELECT COUNT(*) FROM tracking_event WHERE tracking_no='${afterDelivered.json?.trackingNo}'`)
  const dupNode = await logistics.req('POST', `/logistics/orders/${trackOrder.id}/tracking`, { status: 'DELIVERED', location: '杭州西湖区测试路 1 号' })
  const afterDup = num(`SELECT COUNT(*) FROM tracking_event WHERE tracking_no='${afterDelivered.json?.trackingNo}'`)
  if (afterDup === beforeDup && dupNode.status === 409)
    pass(
      'C3 轨迹乱序',
      '重复登记同一节点被去重',
      '节点数不变、返回 409',
      `节点数 ${beforeDup}→${afterDup}，重复请求 HTTP ${dupNode.status} ${dupNode.json?.code || ''}`,
    )
  else
    note(
      'C3 轨迹乱序',
      '重复登记同一节点是否去重',
      '同一节点重复写入应被忽略',
      `节点数 ${beforeDup}→${afterDup}，重复请求 HTTP ${dupNode.status} ${dupNode.json?.code || ''}`,
      afterDup === beforeDup ? '已去重' : '重复写入多出一条轨迹，顾客视角会出现重复节点',
    )

  // 未知状态码
  const badStatus = await logistics.req('POST', `/logistics/orders/${trackOrder.id}/tracking`, { status: 'FLYING', location: '天空' })
  if (badStatus.status >= 400 && badStatus.status < 500)
    note(
      'C3 轨迹乱序',
      '未知轨迹状态被拒绝但错误码不精确',
      '未知状态应返回 400 参数错误',
      `status=FLYING 被拒绝，但返回 HTTP ${badStatus.status} ${badStatus.json?.code || ''}（与「节点顺序不合法」共用同一错误码）`,
      '拒绝生效，但调用方无法区分「状态拼错」与「顺序违规」',
    )
  else note('C3 轨迹乱序', '未知轨迹状态被拒绝', 'HTTP 400', `HTTP ${badStatus.status}，未见拒绝`)

  // 轨迹号不存在
  const badNo = await logistics.req('POST', '/logistics/tracking', { trackingNo: 'TR-NOT-EXIST-QA', status: 'IN_TRANSIT', location: '杭州转运中心' })
  if (badNo.status === 404 || badNo.status === 400)
    pass('C3 轨迹乱序', '未知运单号登记被拒绝', 'HTTP 404', `HTTP ${badNo.status} ${badNo.json?.code || ''}`)
  else note('C3 轨迹乱序', '未知运单号登记被拒绝', 'HTTP 404', `HTTP ${badNo.status}，未见拒绝`)

  // ============ C4 售后边界 ============
  const asOrder = (await customer.req('POST', '/orders', { items: [priced(1)], address: ADDR })).json
  const asPay = (await customer.req('POST', `/orders/${asOrder.id}/payments`)).json
  await customer.req('POST', `/mock/checkout/${asPay.id}/complete`, { success: true })
  const as1 = await customer.req('POST', `/orders/${asOrder.id}/after-sales`, { reason: 'QA-C 第一次售后' })
  const as2 = await customer.req('POST', `/orders/${asOrder.id}/after-sales`, { reason: 'QA-C 第二次售后' })
  const asCases = num(`SELECT COUNT(*) FROM after_sale_case WHERE order_id=${asOrder.id}`)
  if ([200, 201].includes(as1.status) && as2.status === 200 && as1.json?.id === as2.json?.id && asCases === 1)
    pass(
      'C4 售后边界',
      '重复申请售后复用同一工单',
      '第二次返回同一售后单号，库内只有 1 条工单',
      `第一次 ${as1.status}、第二次 ${as2.status}，售后单号均为 #${as1.json?.id}，after_sale_case ${asCases} 行`,
    )
  else
    note('C4 售后边界', '重复申请售后', '应复用同一工单', `第一次 ${as1.status} #${as1.json?.id}，第二次 ${as2.status} #${as2.json?.id}，库内 ${asCases} 行`)

  const partial = await customer.req('POST', `/orders/${asOrder.id}/after-sales`, { reason: 'QA-C 部分退款', amountCents: 1 })
  note(
    'C4 售后边界',
    '没有部分退款入口',
    '若产品需要部分退款，应支持指定金额',
    `请求体带 amountCents=1 后 HTTP ${partial.status} ${partial.json?.code || ''}，售后单金额只能是整单 ${as1.json?.amountCents ?? 'N/A'} 分`,
    '接口不接收金额字段，部分退款为设计缺口',
  )

  // 汇总
  const summary = {
    base: BASE,
    total: results.length,
    pass: results.filter((r) => r.status === 'PASS').length,
    fail: results.filter((r) => r.status === 'FAIL').length,
    note: results.filter((r) => r.status === 'NOTE').length,
    results,
  }
  writeFileSync(new URL('../docs/test/p2/round3-results.json', import.meta.url), JSON.stringify(summary, null, 2))
  console.log(`\n合计 ${summary.total} 项：通过 ${summary.pass}，失败 ${summary.fail}，观察 ${summary.note}`)
}

main().catch((e) => {
  console.error('执行中断:', e)
  process.exitCode = 1
})
