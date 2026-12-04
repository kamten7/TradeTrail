// 阶段 C-5 快速版：12 笔待付款订单，把付款截止时间回拨到 5 分钟前，让下一次扫描直接关单
import { writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'

const DB = process.env.TT_DB || 'tradetrail_r2'
function sql(q) {
  try {
    return execFileSync('docker', ['exec', 'tradetrail-course-mysql-1', 'mysql', '-uroot', '-plocal-course-root', '-N', '-B', '--default-character-set=utf8mb4', '-e', `USE ${DB}; ${q}`], { encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}
const num = (q) => Number(sql(q) || 0)
const BASE = 'http://localhost:8080'
const results = []
let seq = 0
const record = (area, title, status, expected, actual, evidence) => {
  seq += 1
  results.push({ no: seq, area, title, status, expected, actual, evidence })
  console.log(`[${status}] ${area} | ${title}\n        实测: ${actual}${evidence ? `\n        证据: ${evidence}` : ''}`)
}
const pass = (a, t, e, act, ev) => record(a, t, 'PASS', e, act, ev)
const fail = (a, t, e, act, ev) => record(a, t, 'FAIL', e, act, ev)
const note = (a, t, e, act, ev) => record(a, t, 'NOTE', e, act, ev)

const ck = new Map()
let csrf = ''
const keep = (r) => {
  for (const l of r.headers.getSetCookie?.() || []) {
    const [p] = l.split(';')
    const i = p.indexOf('=')
    ck.set(p.slice(0, i), p.slice(i + 1))
  }
}
const hdr = (e = {}) => ({ cookie: [...ck].map(([k, v]) => `${k}=${v}`).join('; '), ...e })
async function call(m, p, b) {
  const h = hdr({ 'x-xsrf-token': csrf })
  if (b !== undefined) h['content-type'] = 'application/json'
  if (m !== 'GET') h['idempotency-key'] = randomUUID()
  const r = await fetch(BASE + p, { method: m, headers: h, body: b === undefined ? undefined : JSON.stringify(b) })
  keep(r)
  const t = await r.text()
  let j
  try {
    j = JSON.parse(t)
  } catch {
    j = undefined
  }
  return { status: r.status, json: j }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function main() {
  csrf = (await call('GET', '/session')).json?.csrfToken || ''
  const lr = await fetch(`${BASE}/login`, { method: 'POST', headers: hdr({ 'content-type': 'application/x-www-form-urlencoded', 'x-xsrf-token': csrf }), body: 'username=customer&password=customer123' })
  keep(lr)
  csrf = (await call('GET', '/session')).json?.csrfToken || ''

  const prods = (await call('GET', '/products')).json
  const prod = prods.filter((p) => p.available >= 20)[0]
  const stock = () => {
    const [available, reserved, sold] = sql(`SELECT available,reserved,sold FROM stock WHERE product_id=${prod.id}`).split('\t').map(Number)
    return { available, reserved, sold }
  }
  const before = stock()
  const N = 12
  const ids = []
  let allPending = true
  for (let i = 0; i < N; i += 1) {
    const r = await call('POST', '/orders', { items: [{ productId: prod.id, quantity: 1, expectedPriceCents: prod.priceCents }], address: '浙江省杭州市西湖区测试路 1 号虚构收货点（批量关单）' })
    if (r.json?.status !== 'PENDING_PAYMENT') allPending = false
    ids.push(r.json?.id)
  }
  const held = stock()
  const idList = ids.join(',')
  if (allPending && held.reserved === before.reserved + N && held.available === before.available - N)
    pass('C5 批量关单', `批量下单 ${N} 笔全部进入待付款并占用库存`, '全部 PENDING_PAYMENT，预留 +12、可售 -12', `${N} 笔均 PENDING_PAYMENT；可售 ${before.available}→${held.available}，预留 ${before.reserved}→${held.reserved}`)
  else fail('C5 批量关单', `批量下单 ${N} 笔全部进入待付款并占用库存`, '全部 PENDING_PAYMENT，预留 +12、可售 -12', `可售 ${before.available}→${held.available}，预留 ${before.reserved}→${held.reserved}`)

  sql(`UPDATE sales_order SET pay_deadline = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 5 MINUTE) WHERE id IN (${idList})`)
  await sleep(9000)

  const closed = num(`SELECT COUNT(*) FROM sales_order WHERE id IN (${idList}) AND status='CLOSED_UNPAID'`)
  const after = stock()
  if (closed === N && after.available === before.available && after.reserved === before.reserved && after.sold === before.sold)
    pass('C5 批量关单', `${N} 笔超时订单在同一轮扫描内全部关闭并回池`, '全部 CLOSED_UNPAID，库存三账回到下单前', `关闭 ${closed}/${N}；可售 ${before.available}→${after.available}、预留 ${before.reserved}→${after.reserved}、已售 ${before.sold}→${after.sold}`)
  else fail('C5 批量关单', `${N} 笔超时订单在同一轮扫描内全部关闭并回池`, '全部 CLOSED_UNPAID，库存三账回到下单前', `关闭 ${closed}/${N}；可售 ${before.available}→${after.available}、预留 ${before.reserved}→${after.reserved}、已售 ${before.sold}→${after.sold}`)

  const released = num(`SELECT COUNT(*) FROM inventory_reservation WHERE order_id IN (${idList}) AND state='RELEASED'`)
  if (released === N) pass('C5 批量关单', '预留记录全部置为 RELEASED', `${N} 条 RELEASED`, `${released}/${N} 条 RELEASED`)
  else fail('C5 批量关单', '预留记录全部置为 RELEASED', `${N} 条 RELEASED`, `${released}/${N} 条`)

  const audit = num(`SELECT COUNT(*) FROM order_status_log WHERE order_id IN (${idList}) AND to_status='CLOSED_UNPAID' AND event='PAY_TIMEOUT' AND actor='scheduler'`)
  if (audit === N) pass('C5 批量关单', '关单审计写明 PAY_TIMEOUT 与 scheduler', `${N} 条日志`, `${audit}/${N} 条 event=PAY_TIMEOUT、actor=scheduler`)
  else fail('C5 批量关单', '关单审计写明 PAY_TIMEOUT 与 scheduler', `${N} 条日志`, `${audit}/${N} 条`)

  const spread = sql(`SELECT TIMESTAMPDIFF(SECOND, MIN(occurred_at), MAX(occurred_at)) FROM order_status_log WHERE order_id IN (${idList}) AND to_status='CLOSED_UNPAID'`)
  note('C5 批量关单', '一批订单的关单时间分散度', '同一轮扫描内应几乎同时关闭', `${N} 笔订单关单日志时间跨度 ${spread} 秒（扫描间隔 2 秒）`, Number(spread) <= 5 ? '单轮批量处理，未逐笔排队' : '存在逐笔处理迹象，量大时关单会推迟')

  const latePay = await call('POST', `/orders/${ids[0]}/payments`)
  if (latePay.status === 409) pass('C5 批量关单', '关单后不可再发起支付', 'HTTP 409', `HTTP ${latePay.status} ${latePay.json?.code}`)
  else fail('C5 批量关单', '关单后不可再发起支付', 'HTTP 409', `HTTP ${latePay.status} ${latePay.json?.code}`)

  const summary = { db: DB, total: results.length, pass: results.filter((r) => r.status === 'PASS').length, fail: results.filter((r) => r.status === 'FAIL').length, note: results.filter((r) => r.status === 'NOTE').length, results }
  writeFileSync(new URL('../docs/test/p2/round3-batch-results.json', import.meta.url), JSON.stringify(summary, null, 2))
  console.log(`\n合计 ${summary.total} 项：通过 ${summary.pass}，失败 ${summary.fail}，观察 ${summary.note}`)
}

main().catch((e) => {
  console.error('执行中断:', e.message)
  process.exitCode = 1
})
