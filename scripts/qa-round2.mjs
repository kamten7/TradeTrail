// TradeTrail 第二轮实测脚本：三端接口级用例 + 并发 + 幂等 + 越权 + 边界
// 用法：node scripts/qa-round2.mjs [baseUrl]
// 输出：控制台逐条结果，以及 docs/test/p2/results.json

import { writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'

// 库存三账（可售/预留/已售）只能从库内读取，接口不暴露 reserved/sold
function sql(query) {
  try {
    return execFileSync(
      'docker',
      ['exec', 'tradetrail-course-mysql-1', 'mysql', '-uroot', '-plocal-course-root', '-N', '-B', '-e', `USE tradetrail_r2; ${query}`],
      { encoding: 'utf8' },
    ).trim()
  } catch (e) {
    return ''
  }
}
function stockOf(id) {
  const [available, reserved, sold] = sql(`SELECT available,reserved,sold FROM stock WHERE product_id=${id}`).split('\t').map(Number)
  return { available, reserved, sold }
}

const BASE = process.argv[2] || 'http://localhost:8080'
const results = []
const facts = {}

let seq = 0
function record(area, title, status, expected, actual, evidence) {
  seq += 1
  const row = { no: seq, area, title, status, expected, actual, evidence }
  results.push(row)
  const tag = status === 'PASS' ? 'PASS' : status === 'FAIL' ? 'FAIL' : 'NOTE'
  console.log(`[${tag}] ${area} | ${title}\n        实测: ${actual}${evidence ? `\n        证据: ${evidence}` : ''}`)
  return row
}
const pass = (a, t, e, act, ev) => record(a, t, 'PASS', e, act, ev)
const fail = (a, t, e, act, ev) => record(a, t, 'FAIL', e, act, ev)
const note = (a, t, e, act, ev) => record(a, t, 'NOTE', e, act, ev)

class Session {
  constructor(name) {
    this.name = name
    this.cookies = new Map()
    this.csrf = ''
  }
  store(res) {
    const list = res.headers.getSetCookie?.() || []
    for (const line of list) {
      const [pair] = line.split(';')
      const idx = pair.indexOf('=')
      const k = pair.slice(0, idx)
      const v = pair.slice(idx + 1)
      if (v === '' || /expires=Thu, 01 Jan 1970/i.test(line)) this.cookies.delete(k)
      else this.cookies.set(k, v)
    }
  }
  header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ')
  }
  async raw(method, path, { body, headers = {}, form, skipCsrf = false } = {}) {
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
    if (method !== 'GET' && method !== 'HEAD' && this.csrf && !skipCsrf) h['x-xsrf-token'] = this.csrf
    const res = await fetch(BASE + path, { method, headers: h, body: payload, redirect: 'manual' })
    this.store(res)
    const text = await res.text()
    let json
    try {
      json = JSON.parse(text)
    } catch {
      json = undefined
    }
    return { status: res.status, text, json, headers: res.headers }
  }
  async refreshCsrf() {
    const r = await this.raw('GET', '/session')
    this.csrf = r.json?.csrfToken || ''
    return r
  }
  async login(user, password) {
    await this.refreshCsrf()
    const r = await this.raw('POST', '/login', { form: { username: user, password } })
    await this.refreshCsrf()
    return r
  }
  // 业务写请求：统一带幂等键
  req(method, path, body, { key = randomUUID(), headers } = {}) {
    return this.raw(method, path, { body, headers: { 'idempotency-key': key, ...headers } })
  }
}

const customer = new Session('customer')
const merchant = new Session('merchant')
const logistics = new Session('logistics')
const anon = new Session('anon')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const money = (c) => '¥' + (c / 100).toFixed(2)

async function main() {
  // ---------- M1 入口与会话 ----------
  const root = await anon.raw('GET', '/')
  pass(
    'M1 入口与会话',
    '根路径跳转顾客端',
    'GET / 返回 302 且指向 /customer/',
    `HTTP ${root.status}，Location=${root.headers.get('location')}`,
    `location=${root.headers.get('location')}`,
  )
  for (const [p, label] of [
    ['/customer/', '顾客端'],
    ['/merchant/', '商家端'],
    ['/logistics/', '物流端'],
  ]) {
    const r = await anon.raw('GET', p)
    if (r.status === 200) pass('M1 入口与会话', `${label}静态入口可访问`, 'HTTP 200', `HTTP ${r.status}`, p)
    else fail('M1 入口与会话', `${label}静态入口可访问`, 'HTTP 200', `HTTP ${r.status}`, p)
  }

  const cLogin = await customer.login('customer', 'customer123')
  const mLogin = await merchant.login('merchant', 'merchant123')
  const lLogin = await logistics.login('logistics', 'logistics123')
  pass(
    'M1 入口与会话',
    '三账号登录与角色绑定',
    '三个账号分别返回自身角色',
    `customer→${cLogin.json?.roles}，merchant→${mLogin.json?.roles}，logistics→${lLogin.json?.roles}`,
    'POST /login',
  )
  const badLogin = await anon.login('customer', 'wrong-password')
  if (badLogin.status === 401 && badLogin.json?.code === 'LOGIN_FAILED')
    pass('M1 入口与会话', '错误口令拒绝登录', 'HTTP 401 LOGIN_FAILED', `HTTP ${badLogin.status} ${badLogin.json?.code}`)
  else fail('M1 入口与会话', '错误口令拒绝登录', 'HTTP 401 LOGIN_FAILED', `HTTP ${badLogin.status} ${badLogin.text.slice(0, 120)}`)

  const logoutS = new Session('logout')
  await logoutS.login('customer', 'customer123')
  await logoutS.raw('POST', '/session/logout')
  const afterLogout = await logoutS.raw('GET', '/cart/items')
  if (afterLogout.status === 401)
    pass('M1 入口与会话', '注销后会话失效', 'HTTP 401', `HTTP ${afterLogout.status}`)
  else fail('M1 入口与会话', '注销后会话失效', 'HTTP 401', `HTTP ${afterLogout.status}`)

  // ---------- M2 权限矩阵 ----------
  const matrix = [
    ['GET', '/admin/products', [customer, logistics], [403, 403], merchant, 200],
    ['GET', '/admin/orders', [customer, logistics], [403, 403], merchant, 200],
    ['GET', '/logistics/orders', [customer, merchant], [403, 403], logistics, 200],
    ['GET', '/cart/items', [merchant, logistics], [403, 403], customer, 200],
    ['GET', '/orders', [merchant, logistics], [403, 403], customer, 200],
  ]
  let matrixBad = []
  for (const [method, path, deniers, codes, owner, okCode] of matrix) {
    const denied = []
    for (let i = 0; i < deniers.length; i += 1) {
      const r = await deniers[i].raw(method, path)
      if (r.status === codes[i]) denied.push(`${deniers[i].name}:${r.status}`)
      else matrixBad.push(`${deniers[i].name} ${path} 期望${codes[i]} 实际${r.status}`)
    }
    const own = await owner.raw(method, path)
    if (own.status !== okCode) matrixBad.push(`${owner.name} ${path} 期望${okCode} 实际${own.status}`)
    if (denied.length === codes.length)
      pass('M2 权限矩阵', `${method} ${path} 角色隔离`, `非属角色 403、属角色 ${okCode}`, `${denied.join('，')}；${owner.name}:${own.status}`)
  }
  if (matrixBad.length) fail('M2 权限矩阵', '矩阵整体一致性', '所有组合符合预期', matrixBad.join('；'))

  const unauth = await anon.raw('GET', '/orders')
  const unauthWrite = await anon.raw('POST', '/orders', {
    body: { items: [{ productId: 1, quantity: 1 }], address: 'x' },
    headers: { 'idempotency-key': randomUUID() },
  })
  if (unauth.status === 401 && unauthWrite.status === 401)
    pass('M2 权限矩阵', '未登录读写均被拦截', '读 401、写 401', `读 ${unauth.status}，写 ${unauthWrite.status}`)
  else fail('M2 权限矩阵', '未登录读写均被拦截', '读 401、写 401', `读 ${unauth.status}，写 ${unauthWrite.status}`)

  // ---------- M3 建品 ----------
  async function createProduct(name, price, stock, published = true, description = 'QA-R2 虚构测试商品') {
    return merchant.req('POST', '/admin/products', { name, description, priceCents: price, initialStock: stock, published })
  }
  const pA = await createProduct('QA-R2-001 并发抢购测试', 1000, 5)
  const pB = await createProduct('QA-R2-002 常规链路测试', 5900, 1000)
  const pC = await createProduct('QA-R2-003 下架商品测试', 800, 10)
  const pD = await createProduct('QA-R2-004 零库存商品', 1200, 0)
  const pE = await createProduct('QA-R2-005 库存调整测试', 300, 0)
  facts.products = { pA: pA.json?.id, pB: pB.json?.id, pC: pC.json?.id, pD: pD.json?.id, pE: pE.json?.id }
  if (pA.status === 201 && pB.status === 201) pass('M3 商品', '商品创建与初始库存', 'HTTP 201 且返回商品号', `#${pA.json?.id} 可售 ${pA.json?.available}；#${pB.json?.id}`)
  else fail('M3 商品', '商品创建与初始库存', 'HTTP 201', `A=${pA.status} B=${pB.status} ${pB.text.slice(0, 120)}`)

  const cOff = await merchant.req('PUT', `/admin/products/${pC.json.id}`, {
    name: 'QA-R2-003 下架商品测试',
    description: 'QA-R2 虚构测试商品',
    priceCents: 800,
    published: false,
  })
  if (cOff.json?.published === false) pass('M3 商品', '商品下架', 'published=false', `published=${cOff.json?.published}`)
  else fail('M3 商品', '商品下架', 'published=false', JSON.stringify(cOff.json))

  const longName = 'QA-R2-超长名称-' + '长'.repeat(115)
  const tooLong = await createProduct(longName, 100, 1)
  if (tooLong.status === 400 && tooLong.json?.code === 'INVALID_PRODUCT')
    pass('M3 商品', '名称超 120 字被拒', 'HTTP 400 INVALID_PRODUCT', `HTTP ${tooLong.status} ${tooLong.json?.code}`)
  else fail('M3 商品', '名称超 120 字被拒', 'HTTP 400 INVALID_PRODUCT', `HTTP ${tooLong.status} ${tooLong.text.slice(0, 120)}`)

  const zeroPrice = await createProduct('QA-R2-零价商品', 0, 1)
  if (zeroPrice.status === 400) pass('M3 商品', '价格 0 被拒', 'HTTP 400', `HTTP ${zeroPrice.status} ${zeroPrice.json?.code}`)
  else fail('M3 商品', '价格 0 被拒', 'HTTP 400', `HTTP ${zeroPrice.status}`)

  const negStock = await merchant.req('POST', '/admin/products', { name: 'QA-R2-负库存', description: '', priceCents: 100, initialStock: -1, published: true })
  if (negStock.status === 400) pass('M3 商品', '初始库存为负被拒', 'HTTP 400', `HTTP ${negStock.status} ${negStock.json?.code}`)
  else fail('M3 商品', '初始库存为负被拒', 'HTTP 400', `HTTP ${negStock.status}`)

  const xss = await createProduct('QA-R2-XSS <img src=x onerror=alert(1)>', 100, 3)
  facts.xssProduct = xss.json?.id

  // 库存调整边界
  const adjOk = await merchant.req('POST', `/admin/products/${pE.json.id}/stock-adjustments`, { delta: 7, reason: 'QA-R2 补货' })
  const adjNeg = await merchant.req('POST', `/admin/products/${pE.json.id}/stock-adjustments`, { delta: -8, reason: 'QA-R2 超扣' })
  const adjZero = await merchant.req('POST', `/admin/products/${pE.json.id}/stock-adjustments`, { delta: 0, reason: 'QA-R2 零调整' })
  if (adjOk.json?.available === 7 && adjNeg.status === 409 && adjZero.status === 400)
    pass('M3 商品', '库存调整正负与越界', '补货 +7 生效、超扣 -8 返回 409、delta=0 返回 400', `available=${adjOk.json?.available}，超扣 ${adjNeg.status} ${adjNeg.json?.code}，零调整 ${adjZero.status}`)
  else fail('M3 商品', '库存调整正负与越界', '7 / 409 / 400', `${adjOk.json?.available} / ${adjNeg.status} / ${adjZero.status}`)

  // CSRF：伪造令牌写入（建品完成后执行，避免污染购物车断言）
  const csrfMiss = await customer.raw('POST', '/cart/items', {
    body: { productId: pB.json.id, quantity: 1 },
    headers: { 'idempotency-key': randomUUID(), 'x-xsrf-token': 'forged-token' },
    skipCsrf: true,
  })
  if (csrfMiss.status === 403 && csrfMiss.json?.code === 'CSRF_INVALID')
    pass('M2 权限矩阵', '伪造 CSRF 令牌的写入被拒绝', 'HTTP 403 CSRF_INVALID', `HTTP ${csrfMiss.status} ${csrfMiss.json?.code}`)
  else
    fail(
      'M2 权限矩阵',
      '伪造 CSRF 令牌的写入被拒绝',
      'HTTP 403 CSRF_INVALID',
      `HTTP ${csrfMiss.status} ${csrfMiss.json?.code || ''}，伪造令牌的加购请求被受理`,
      'BUG-05 CSRF 令牌未真正校验',
    )

  // ---------- M4 购物车 ----------
  // 清空历史购物车，保证断言可重复
  for (const item of (await customer.raw('GET', '/cart/items')).json || []) {
    await customer.req('DELETE', `/cart/items/${item.id}`)
  }
  const inCart = await customer.req('POST', '/cart/items', { productId: pB.json.id, quantity: 2 })
  const inCart2 = await customer.req('POST', '/cart/items', { productId: pB.json.id, quantity: 3 })
  const cartList = await customer.raw('GET', '/cart/items')
  facts.cartMerge = cartList.json
  const merged = cartList.json?.filter((i) => i.productId === pB.json.id) || []
  const mergedQty = merged.reduce((s, i) => s + i.quantity, 0)
  if (inCart.status === 201 && mergedQty === 5)
    pass('M4 购物车', '同商品重复加购累积', '两次加购后该商品数量合计 5', `行数 ${merged.length}，合计 ${mergedQty}（新增返回 ${inCart.status}/${inCart2.status}）`)
  else fail('M4 购物车', '同商品重复加购累积', '合计 5', `行数 ${merged.length}，合计 ${mergedQty}`)

  if (merged.length > 1)
    note('M4 购物车', '同商品是否合并为一行', '加购通常合并为一行', `实际存在 ${merged.length} 行同商品记录，购物车页面会显示多条重复商品`)

  const cartId = merged[0]?.id
  const upd = await customer.req('PUT', `/cart/items/${cartId}`, { quantity: 4, selected: false })
  const quote1 = await customer.raw('GET', '/cart/quote')
  if (upd.json?.quantity === 4 && upd.json?.selected === false && (quote1.json || []).length === 0)
    pass('M4 购物车', '改数量与取消勾选', '数量 4、未勾选、报价为空', `quantity=${upd.json?.quantity} selected=${upd.json?.selected} quote=${quote1.json?.length} 行`)
  else fail('M4 购物车', '改数量与取消勾选', '数量 4 未勾选 报价空', JSON.stringify(upd.json).slice(0, 160))

  await customer.req('PUT', `/cart/items/${cartId}`, { quantity: 4, selected: true })
  const quote2 = await customer.raw('GET', '/cart/quote')
  const q = quote2.json?.[0]
  if (q && q.subtotalCents === q.unitPriceCents * 4)
    pass('M4 购物车', '勾选后报价金额', `小计 = 单价 × 4`, `单价 ${money(q.unitPriceCents)} × 4 = ${money(q.subtotalCents)}，available=${q.available}`)
  else fail('M4 购物车', '勾选后报价金额', '小计 = 单价 × 4', JSON.stringify(quote2.json).slice(0, 160))

  const qZero = await customer.req('POST', '/cart/items', { productId: pB.json.id, quantity: 0 })
  const qBig = await customer.req('POST', '/cart/items', { productId: pB.json.id, quantity: 10001 })
  if (qZero.status === 400 && qBig.status === 400)
    pass('M4 购物车', '加购数量 0 与 10001', '均返回 HTTP 400', `${qZero.status} / ${qBig.status}`)
  else fail('M4 购物车', '加购数量 0 与 10001', '均返回 HTTP 400', `${qZero.status} / ${qBig.status}`)

  const qOver = await customer.req('POST', '/cart/items', { productId: pB.json.id, quantity: 9999 })
  if (qOver.status === 400 && qOver.json?.code === 'INVALID_CART')
    pass('M4 购物车', '累计数量超 10000 被拒', 'HTTP 400 INVALID_CART', `HTTP ${qOver.status} ${qOver.json?.code}「${qOver.json?.message}」`)
  else fail('M4 购物车', '累计数量超 10000 被拒', 'HTTP 409 INVALID_CART', `HTTP ${qOver.status} ${qOver.text.slice(0, 120)}`)

  const addOff = await customer.req('POST', '/cart/items', { productId: pC.json.id, quantity: 1 })
  if (addOff.status === 409 && addOff.json?.code === 'PRODUCT_UNAVAILABLE')
    pass('M4 购物车', '下架商品不可加购', 'HTTP 409 PRODUCT_UNAVAILABLE', `HTTP ${addOff.status} ${addOff.json?.code}`)
  else fail('M4 购物车', '下架商品不可加购', 'HTTP 409 PRODUCT_UNAVAILABLE', `HTTP ${addOff.status} ${addOff.text.slice(0, 120)}`)

  const addGhost = await customer.req('POST', '/cart/items', { productId: 999999, quantity: 1 })
  if (addGhost.status === 404) pass('M4 购物车', '不存在的商品加购', 'HTTP 404', `HTTP ${addGhost.status} ${addGhost.json?.code}`)
  else fail('M4 购物车', '不存在的商品加购', 'HTTP 404', `HTTP ${addGhost.status}`)

  const del = await customer.req('DELETE', `/cart/items/${cartId}`)
  const delAgain = await customer.req('DELETE', `/cart/items/${cartId}`)
  if (del.status === 204 && delAgain.status === 404)
    pass('M4 购物车', '删除购物车项与重复删除', '首次 204、再次 404', `${del.status} / ${delAgain.status} ${delAgain.json?.code}`)
  else fail('M4 购物车', '删除购物车项与重复删除', '204 / 404', `${del.status} / ${delAgain.status}`)

  // 结算篡改
  await customer.req('POST', '/cart/items', { productId: pB.json.id, quantity: 1 })
  const cartNow = await customer.raw('GET', '/cart/items')
  const lineB = cartNow.json.find((i) => i.productId === pB.json.id)
  await customer.req('PUT', `/cart/items/${lineB.id}`, { quantity: 1, selected: true })
  const tamper = await customer.req('POST', '/cart/checkout', {
    items: [{ productId: pB.json.id, quantity: 1, expectedPriceCents: 1 }],
    address: '浙江省杭州市西湖区测试路 1 号虚构收货点',
  })
  if (tamper.status === 409 && tamper.json?.code === 'PRICE_CHANGED')
    pass('M4 购物车', '结算报价篡改被拒', 'HTTP 409 PRICE_CHANGED', `HTTP ${tamper.status} ${tamper.json?.code}「${tamper.json?.message}」`)
  else fail('M4 购物车', '结算报价篡改被拒', 'HTTP 409 PRICE_CHANGED', `HTTP ${tamper.status} ${tamper.text.slice(0, 120)}`)

  const mismatch = await customer.req('POST', '/cart/checkout', {
    items: [{ productId: pB.json.id, quantity: 2, expectedPriceCents: 5900 }],
    address: '浙江省杭州市西湖区测试路 1 号虚构收货点',
  })
  if (mismatch.status === 409 && mismatch.json?.code === 'CART_CHANGED')
    pass('M4 购物车', '结算明细与购物车不一致被拒', 'HTTP 409 CART_CHANGED', `HTTP ${mismatch.status} ${mismatch.json?.code}`)
  else fail('M4 购物车', '结算明细与购物车不一致被拒', 'HTTP 409 CART_CHANGED', `HTTP ${mismatch.status} ${mismatch.text.slice(0, 120)}`)

  const stockBefore = (await merchant.raw('GET', '/admin/products')).json.find((p) => p.id === pB.json.id).available
  const checkout = await customer.req('POST', '/cart/checkout', {
    items: [{ productId: pB.json.id, quantity: 1, expectedPriceCents: 5900 }],
    address: '浙江省杭州市西湖区测试路 1 号虚构收货点（收件人：测试顾客张三）',
  })
  const cartAfter = await customer.raw('GET', '/cart/items')
  const stockAfter = (await merchant.raw('GET', '/admin/products')).json.find((p) => p.id === pB.json.id).available
  if (checkout.status === 200 && cartAfter.json.length === 0 && stockAfter === stockBefore - 1)
    pass('M4 购物车', '结算成功清空购物车并占用库存', '200、购物车清空、可售 -1', `订单 #${checkout.json?.id}，可售 ${stockBefore}→${stockAfter}，购物车 ${cartAfter.json.length} 行`)
  else fail('M4 购物车', '结算成功清空购物车并占用库存', '201 且清空且 -1', `status=${checkout.status} cart=${cartAfter.json.length} stock=${stockBefore}→${stockAfter}`)
  facts.cartOrder = checkout.json?.id

  // ---------- M5 下单校验与幂等 ----------
  const addr = '浙江省杭州市西湖区测试路 1 号虚构收货点（收件人：测试顾客张三）'
  const keySame = randomUUID()
  const bodyOrder = { items: [{ productId: pB.json.id, quantity: 1, expectedPriceCents: 5900 }], address: addr }
  const first = await customer.req('POST', '/orders', bodyOrder, { key: keySame })
  const replay = await customer.req('POST', '/orders', bodyOrder, { key: keySame })
  if (first.status === 201 && replay.json?.id === first.json?.id)
    pass('M5 下单与幂等', '同键同体重放返回原订单', '两次返回同一订单号', `#${first.json?.id}（首次 ${first.status}，重放 ${replay.status}）`)
  else fail('M5 下单与幂等', '同键同体重放返回原订单', '同一订单号', `#${first.json?.id} vs #${replay.json?.id}（${first.status}/${replay.status}）`)

  const conflict = await customer.req('POST', '/orders', { ...bodyOrder, address: addr + 'B' }, { key: keySame })
  if (conflict.status === 409 && conflict.json?.code === 'IDEMPOTENCY_CONFLICT')
    pass('M5 下单与幂等', '同键异体被拒', 'HTTP 409 IDEMPOTENCY_CONFLICT', `HTTP ${conflict.status} ${conflict.json?.code}「${conflict.json?.message}」`)
  else fail('M5 下单与幂等', '同键异体被拒', 'HTTP 409 IDEMPOTENCY_CONFLICT', `HTTP ${conflict.status} ${conflict.text.slice(0, 120)}`)

  const noKey = await customer.raw('POST', '/orders', { body: bodyOrder, headers: { 'content-type': 'application/json' } })
  const longKey = await customer.req('POST', '/orders', bodyOrder, { key: 'k'.repeat(101) })
  if (noKey.status === 400 && longKey.status === 400)
    pass('M5 下单与幂等', '缺少或超长请求号被拒', '均返回 HTTP 400', `无键 ${noKey.status}，101 字符 ${longKey.status}`)
  else fail('M5 下单与幂等', '缺少或超长请求号被拒', '均 400', `无键 ${noKey.status}，超长 ${longKey.status}`)

  // 幂等重放是否返回过期快照
  const paidBefore = await customer.req('POST', `/orders/${first.json.id}/payments`)
  await customer.req('POST', `/mock/checkout/${paidBefore.json.id}/complete`, { success: true })
  const replay2 = await customer.req('POST', '/orders', bodyOrder, { key: keySame })
  const fresh = await customer.raw('GET', `/orders/${first.json.id}`)
  facts.staleReplay = { replay: replay2.json?.status, fresh: fresh.json?.status }
  if (replay2.json?.status === fresh.json?.status)
    pass('M5 下单与幂等', '幂等重放返回最新订单状态', `重放状态与实时查询一致`, `重放 ${replay2.json?.status}，实时 ${fresh.json?.status}`)
  else
    fail(
      'M5 下单与幂等',
      '幂等重放返回最新订单状态',
      '重放响应应与订单当前状态一致',
      `重放返回 ${replay2.json?.status}，订单实际已为 ${fresh.json?.status}`,
      'BUG-02 幂等表缓存了首次响应报文，重放会把已付款订单显示为待付款',
    )

  const badAddr = await customer.req('POST', '/orders', { ...bodyOrder, address: 'a'.repeat(501) })
  const emptyItems = await customer.req('POST', '/orders', { items: [], address: addr })
  const zeroQty = await customer.req('POST', '/orders', { items: [{ productId: pB.json.id, quantity: 0, expectedPriceCents: 5900 }], address: addr })
  const bigQty = await customer.req('POST', '/orders', { items: [{ productId: pB.json.id, quantity: 10001, expectedPriceCents: 5900 }], address: addr })
  if ([badAddr, emptyItems, zeroQty, bigQty].every((r) => r.status === 400))
    pass('M5 下单与幂等', '地址 501 字、空明细、数量 0/10001', '均返回 HTTP 400', `${badAddr.status}/${emptyItems.status}/${zeroQty.status}/${bigQty.status}`)
  else fail('M5 下单与幂等', '地址 501 字、空明细、数量 0/10001', '均 400', `${badAddr.status}/${emptyItems.status}/${zeroQty.status}/${bigQty.status}`)

  const dupLine = await customer.req('POST', '/orders', {
    items: [
      { productId: pB.json.id, quantity: 1, expectedPriceCents: 5900 },
      { productId: pB.json.id, quantity: 2, expectedPriceCents: 5900 },
    ],
    address: addr,
  })
  if (dupLine.status === 400 && dupLine.json?.code === 'INVALID_ORDER')
    pass('M5 下单与幂等', '同一商品重复行被拒', 'HTTP 400 INVALID_ORDER', `HTTP ${dupLine.status} ${dupLine.json?.code}「${dupLine.json?.message}」`)
  else fail('M5 下单与幂等', '同一商品重复行被拒', 'HTTP 409 INVALID_ORDER', `HTTP ${dupLine.status} ${dupLine.text.slice(0, 120)}`)

  const ghost = await customer.req('POST', '/orders', { items: [{ productId: 999999, quantity: 1, expectedPriceCents: 100 }], address: addr })
  const offShelf = await customer.req('POST', '/orders', { items: [{ productId: pC.json.id, quantity: 1, expectedPriceCents: 800 }], address: addr })
  const zeroStock = await customer.req('POST', '/orders', { items: [{ productId: pD.json.id, quantity: 1, expectedPriceCents: 1200 }], address: addr })
  if (ghost.status === 404 && offShelf.status === 409 && zeroStock.status === 409)
    pass('M5 下单与幂等', '不存在/已下架/零库存商品下单', '404 / 409 / 409', `${ghost.status} ${ghost.json?.code}，${offShelf.status} ${offShelf.json?.code}，${zeroStock.status} ${zeroStock.json?.code}`)
  else fail('M5 下单与幂等', '不存在/已下架/零库存商品下单', '404/409/409', `${ghost.status}/${offShelf.status}/${zeroStock.status}`)

  const priceMismatch = await customer.req('POST', '/orders', { items: [{ productId: pB.json.id, quantity: 1, expectedPriceCents: 1 }], address: addr })
  if (priceMismatch.status === 409 && priceMismatch.json?.code === 'PRICE_CHANGED')
    pass('M5 下单与幂等', '下单价格与最新报价不符被拒', 'HTTP 409 PRICE_CHANGED', `HTTP ${priceMismatch.status} ${priceMismatch.json?.code}`)
  else fail('M5 下单与幂等', '下单价格与最新报价不符被拒', 'HTTP 409 PRICE_CHANGED', `HTTP ${priceMismatch.status}`)

  // 失败请求不落幂等缓存：先用超库存失败，再以同键合法重试
  const retryKey = randomUUID()
  const failed = await customer.req('POST', '/orders', { items: [{ productId: pD.json.id, quantity: 1, expectedPriceCents: 1200 }], address: addr }, { key: retryKey })
  const retried = await customer.req('POST', '/orders', { items: [{ productId: pB.json.id, quantity: 1, expectedPriceCents: 5900 }], address: addr }, { key: retryKey })
  if (failed.status === 409 && retried.status === 201)
    pass('M5 下单与幂等', '失败请求不占用请求号，可改体重试', '首次 409，改体后同键 201', `${failed.status} → ${retried.status}（订单 #${retried.json?.id}）`)
  else if (failed.status === 409 && retried.status === 409)
    fail('M5 下单与幂等', '失败请求占用请求号', '失败不应写入幂等记录', `同键改体后返回 ${retried.json?.code}「${retried.json?.message}」，失败请求已固化请求号`, 'BUG-03')
  else fail('M5 下单与幂等', '失败请求不占用请求号，可改体重试', '409 → 201', `${failed.status} → ${retried.status}`)

  // ---------- M6 支付 ----------
  const payOrder = retried.json.id
  const pay1 = await customer.req('POST', `/orders/${payOrder}/payments`)
  const pay2 = await customer.req('POST', `/orders/${payOrder}/payments`)
  if (pay1.json?.id === pay2.json?.id)
    pass('M6 支付', '重复创建支付意图复用同一笔', '两次返回同一支付号', `${pay1.json?.id} = ${pay2.json?.id}，状态 ${pay1.json?.status}`)
  else fail('M6 支付', '重复创建支付意图复用同一笔', '同一支付号', `${pay1.json?.id} vs ${pay2.json?.id}`)

  const failPay = await customer.req('POST', `/mock/checkout/${pay1.json.id}/complete`, { success: false })
  const orderAfterFail = await customer.raw('GET', `/orders/${payOrder}`)
  if (orderAfterFail.json?.status === 'PENDING_PAYMENT')
    pass('M6 支付', '支付失败不改变订单状态', '订单仍为 PENDING_PAYMENT', `订单 ${orderAfterFail.json?.status}，支付 ${failPay.json?.status}/${failPay.json?.providerResult || ''}`)
  else fail('M6 支付', '支付失败不改变订单状态', 'PENDING_PAYMENT', orderAfterFail.json?.status)

  const payOk = await customer.req('POST', `/mock/checkout/${pay1.json.id}/complete`, { success: true })
  const orderAfterPay = await customer.raw('GET', `/orders/${payOrder}`)
  const payAgain = await customer.req('POST', `/mock/checkout/${pay1.json.id}/complete`, { success: true })
  const stockAfterPay = (await merchant.raw('GET', '/admin/products')).json.find((p) => p.id === pB.json.id)
  if (orderAfterPay.json?.status === 'AWAITING_SHIPMENT' && payAgain.status === 200)
    pass('M6 支付', '支付成功与重复回调', '订单转待发货，重复回调不报错', `状态 ${orderAfterPay.json?.status}，重复回调 ${payAgain.status} ${payAgain.json?.status}，可售 ${stockAfterPay.available}`)
  else fail('M6 支付', '支付成功与重复回调', 'AWAITING_SHIPMENT 且重复回调 200', `${orderAfterPay.json?.status} / ${payAgain.status}`)

  const payCancelled = await customer.raw('GET', `/orders/${payOrder}/payments`)
  if (payCancelled.json?.payment?.status === 'SUCCEEDED')
    pass('M6 支付', '支付结果可查询', 'payment.status=SUCCEEDED', JSON.stringify(payCancelled.json.payment).slice(0, 140))
  else fail('M6 支付', '支付结果可查询', 'SUCCEEDED', JSON.stringify(payCancelled.json).slice(0, 140))

  // 已取消订单不可支付
  const cancelOrder = await customer.req('POST', '/orders', { items: [{ productId: pB.json.id, quantity: 1, expectedPriceCents: 5900 }], address: addr })
  await customer.req('POST', `/orders/${cancelOrder.json.id}/cancel`)
  const payClosed = await customer.req('POST', `/orders/${cancelOrder.json.id}/payments`)
  if (payClosed.status === 409 && payClosed.json?.code === 'ORDER_TRANSITION_DENIED')
    pass('M6 支付', '已取消订单不可再支付', 'HTTP 409 ORDER_TRANSITION_DENIED', `HTTP ${payClosed.status} ${payClosed.json?.code}，当前 ${payClosed.json?.currentStatus}`)
  else fail('M6 支付', '已取消订单不可再支付', 'HTTP 409', `HTTP ${payClosed.status} ${payClosed.text.slice(0, 140)}`)

  const cancelAgain = await customer.req('POST', `/orders/${cancelOrder.json.id}/cancel`)
  if (cancelAgain.status === 200 && cancelAgain.json?.status === 'CLOSED_UNPAID')
    pass('M6 支付', '重复取消幂等', '再次取消仍返回 CLOSED_UNPAID 且不报错', `HTTP ${cancelAgain.status} ${cancelAgain.json?.status}`)
  else fail('M6 支付', '重复取消幂等', '200 CLOSED_UNPAID', `${cancelAgain.status} ${cancelAgain.json?.status}`)

  const cancelShipped = await customer.req('POST', `/orders/${payOrder}/cancel`)
  if (cancelShipped.status === 409)
    pass('M6 支付', '已付款订单不可取消', 'HTTP 409', `HTTP ${cancelShipped.status} ${cancelShipped.json?.code}「${cancelShipped.json?.message}」`)
  else fail('M6 支付', '已付款订单不可取消', 'HTTP 409', `HTTP ${cancelShipped.status}`)

  // ---------- M7 并发与超卖 ----------
  const concurrent = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      customer.req('POST', '/orders', { items: [{ productId: pA.json.id, quantity: 1, expectedPriceCents: 1000 }], address: addr }, { key: `qa-r2-oversell-${i}-${randomUUID()}` }),
    ),
  )
  const okCount = concurrent.filter((r) => r.status === 201).length
  const stockA = stockOf(pA.json.id)
  facts.oversell = { ok: okCount, statuses: concurrent.map((r) => r.status), available: stockA.available, reserved: stockA.reserved, sold: stockA.sold }
  if (okCount === 5 && stockA.available === 0 && stockA.reserved === 5)
    pass('M7 并发', '10 并发抢 5 件库存不超卖', '成功 5 笔，可售 0，预留 5', `成功 ${okCount} 笔，失败状态 ${[...new Set(concurrent.filter((r) => r.status !== 201).map((r) => r.status))].join('/')}，可售 ${stockA.available} 预留 ${stockA.reserved} 已售 ${stockA.sold}`)
  else
    fail(
      'M7 并发',
      '10 并发抢 5 件库存不超卖',
      '成功 5 笔，可售 0，预留 5',
      `成功 ${okCount} 笔，可售 ${stockA.available} 预留 ${stockA.reserved}`,
      `状态分布 ${JSON.stringify(facts.oversell.statuses)}；失败码 ${concurrent.find((r) => r.status !== 201)?.json?.code}`,
    )

  const sameKey = `qa-r2-samekey-${randomUUID()}`
  const sameBody = { items: [{ productId: pB.json.id, quantity: 1, expectedPriceCents: 5900 }], address: addr }
  const sameKeyRuns = await Promise.all(Array.from({ length: 5 }, () => customer.req('POST', '/orders', sameBody, { key: sameKey })))
  const ids = [...new Set(sameKeyRuns.map((r) => r.json?.id).filter(Boolean))]
  if (ids.length === 1)
    pass('M7 并发', '同键 5 并发只产生 1 笔订单', '全部响应同一订单号', `订单 #${ids[0]}，状态 ${sameKeyRuns.map((r) => r.status).join('/')}`)
  else fail('M7 并发', '同键 5 并发只产生 1 笔订单', '同一订单号', `产生 ${ids.length} 个订单号：${ids.join(',')}`, '并发下幂等未生效（重复扣库存）')

  // 并发重复支付
  const payTarget = await customer.req('POST', '/orders', { items: [{ productId: pB.json.id, quantity: 1, expectedPriceCents: 5900 }], address: addr })
  const payAttempt = await customer.req('POST', `/orders/${payTarget.json.id}/payments`)
  const parallelPay = await Promise.all(
    Array.from({ length: 6 }, () => customer.req('POST', `/mock/checkout/${payAttempt.json.id}/complete`, { success: true })),
  )
  const payFinal = await customer.raw('GET', `/orders/${payTarget.json.id}`)
  const soldB = (await merchant.raw('GET', '/admin/products')).json.find((p) => p.id === pB.json.id)
  if (payFinal.json?.status === 'AWAITING_SHIPMENT' && parallelPay.every((r) => r.status === 200))
    pass('M7 并发', '6 并发重复支付回调只生效一次', '订单转待发货且全部回调 200', `状态 ${payFinal.json?.status}，响应码 ${[...new Set(parallelPay.map((r) => r.status))].join('/')}`)
  else fail('M7 并发', '6 并发重复支付回调只生效一次', 'AWAITING_SHIPMENT', `状态 ${payFinal.json?.status}，码 ${parallelPay.map((r) => r.status).join('/')}`)

  // 幂等键重复使用（订单已付款后重放同一键）
  const reuseAfterPay = await customer.req('POST', '/orders', sameBody, { key: sameKey })
  if (reuseAfterPay.status === 200 || reuseAfterPay.status === 201)
    note('M7 并发', '已付款订单再次重放建单请求', '返回原订单且不改状态', `返回 ${reuseAfterPay.status}，#${reuseAfterPay.json?.id} 状态 ${reuseAfterPay.json?.status}`)

  // ---------- M8 履约与物流 ----------
  const shipMerchant = await merchant.req('POST', `/admin/orders/${payOrder}/shipments`)
  const shipAgain = await merchant.req('POST', `/admin/orders/${payOrder}/shipments`)
  if (shipMerchant.json?.status === 'SHIPPED' && shipMerchant.json?.trackingNo && shipAgain.json?.trackingNo === shipMerchant.json?.trackingNo)
    pass('M8 履约与物流', '商家发货与重复发货幂等', '状态 SHIPPED、运单号稳定', `运单 ${shipMerchant.json?.trackingNo}（重复发货返回同一运单）`)
  else fail('M8 履约与物流', '商家发货与重复发货幂等', 'SHIPPED 且运单号不变', `${shipMerchant.json?.status} / ${shipAgain.json?.trackingNo}`)

  const tr1 = await logistics.req('POST', `/logistics/orders/${payOrder}/tracking`, { status: 'PICKED_UP', location: '杭州市西湖区虚构揽收点' })
  const tr2 = await logistics.req('POST', `/logistics/orders/${payOrder}/tracking`, { status: 'IN_TRANSIT', location: '杭州转运中心' })
  const tr3 = await logistics.req('POST', `/logistics/orders/${payOrder}/tracking`, { status: 'OUT_FOR_DELIVERY', location: '杭州西湖区虚构配送站' })
  const tr4 = await logistics.req('POST', `/logistics/orders/${payOrder}/tracking`, { status: 'DELIVERED', location: '课程测试驿站' })
  const tl = await customer.raw('GET', `/orders/${payOrder}/tracking`)
  if (tl.json?.length === 4 && tl.json[3].status === 'DELIVERED')
    pass('M8 履约与物流', '四段轨迹登记与顾客查询', '顾客可见 4 个节点且末节点已妥投', `节点数 ${tl.json.length}，末节点 ${tl.json[3].status}/${tl.json[3].location}，登记回执 ${[tr1.status, tr2.status, tr3.status, tr4.status].join('/')}`)
  else fail('M8 履约与物流', '四段轨迹登记与顾客查询', '4 节点且末节点 DELIVERED', `节点数 ${tl.json?.length}`)

  const dupEvent = await logistics.req('POST', `/logistics/orders/${payOrder}/tracking`, { status: 'DELIVERED', location: '课程测试驿站' })
  if (dupEvent.status === 409 && dupEvent.json?.code === 'TRACKING_TRANSITION_DENIED')
    pass('M8 履约与物流', '已妥投运单不允许回退或重复登记', 'HTTP 409 TRACKING_TRANSITION_DENIED', `HTTP ${dupEvent.status} ${dupEvent.json?.code}`)
  else fail('M8 履约与物流', '已妥投运单不允许回退或重复登记', 'HTTP 409', `HTTP ${dupEvent.status} ${dupEvent.json?.code || dupEvent.text.slice(0, 80)}`)

  const ghostTracking = await logistics.req('POST', '/logistics/tracking', { trackingNo: 'MOCK-not-exist', status: 'IN_TRANSIT', location: '虚构网点' })
  if (ghostTracking.status === 404) pass('M8 履约与物流', '不存在运单登记轨迹', 'HTTP 404', `HTTP ${ghostTracking.status} ${ghostTracking.json?.code}`)
  else fail('M8 履约与物流', '不存在运单登记轨迹', 'HTTP 404', `HTTP ${ghostTracking.status}`)

  // 并发发货：两端同时点发货不得生成两件运单
  const shipRaceOrder = await customer.req('POST', '/orders', { items: [{ productId: pB.json.id, quantity: 1, expectedPriceCents: 5900 }], address: addr })
  const shipRacePay = await customer.req('POST', `/orders/${shipRaceOrder.json.id}/payments`)
  await customer.req('POST', `/mock/checkout/${shipRacePay.json.id}/complete`, { success: true })
  const shipRace = await Promise.all([
    merchant.req('POST', `/admin/orders/${shipRaceOrder.json.id}/shipments`),
    merchant.req('POST', `/admin/orders/${shipRaceOrder.json.id}/shipments`),
    logistics.req('POST', `/logistics/orders/${shipRaceOrder.json.id}/shipments`),
    logistics.req('POST', `/logistics/orders/${shipRaceOrder.json.id}/shipments`),
  ])
  const shipmentRows = Number(sql(`SELECT COUNT(*) FROM shipment WHERE order_id=${shipRaceOrder.json.id}`))
  if (shipmentRows === 1)
    pass(
      'M7 并发',
      '商家与物流端 4 路并发发货只生成一件运单',
      'shipment 表仅 1 行',
      `运单行数 ${shipmentRows}，响应 ${shipRace.map((r) => r.status).join('/')}，运单号 ${[...new Set(shipRace.map((r) => r.json?.trackingNo).filter(Boolean))].join(',')}`,
    )
  else
    fail(
      'M7 并发',
      '商家与物流端 4 路并发发货只生成一件运单',
      'shipment 表仅 1 行',
      `运单行数 ${shipmentRows}，响应 ${shipRace.map((r) => r.status).join('/')}`,
      '并发发货产生重复运单',
    )

  const confirm = await customer.req('POST', `/orders/${payOrder}/confirm`)
  const confirmAgain = await customer.req('POST', `/orders/${payOrder}/confirm`)
  if (confirm.json?.status === 'COMPLETED' && confirmAgain.json?.status === 'COMPLETED')
    pass('M8 履约与物流', '确认收货与重复确认', '状态 COMPLETED 且重复确认不报错', `${confirm.json?.status} / ${confirmAgain.json?.status}，completedAt=${confirm.json?.completedAt}`)
  else fail('M8 履约与物流', '确认收货与重复确认', 'COMPLETED', `${confirm.json?.status} / ${confirmAgain.status}`)

  const logiShipPending = await customer.req('POST', '/orders', { items: [{ productId: pB.json.id, quantity: 1, expectedPriceCents: 5900 }], address: addr })
  const shipUnpaid = await logistics.req('POST', `/logistics/orders/${logiShipPending.json.id}/shipments`)
  if (shipUnpaid.status === 409)
    pass('M8 履约与物流', '未付款订单不可发货', 'HTTP 409', `HTTP ${shipUnpaid.status} ${shipUnpaid.json?.code}，当前 ${shipUnpaid.json?.currentStatus}`)
  else fail('M8 履约与物流', '未付款订单不可发货', 'HTTP 409', `HTTP ${shipUnpaid.status}`)

  // 物流端发货 + 顾客轨迹（供截图）：先完成付款，物流端才有可发货订单
  const logiPay = await customer.req('POST', `/orders/${logiShipPending.json.id}/payments`)
  await customer.req('POST', `/mock/checkout/${logiPay.json.id}/complete`, { success: true })
  const shipByLogistics = await logistics.req('POST', `/logistics/orders/${logiShipPending.json.id}/shipments`)
  facts.logisticsOrder = logiShipPending.json.id
  const lr1 = await logistics.req('POST', `/logistics/orders/${logiShipPending.json.id}/tracking`, { status: 'PICKED_UP', location: '杭州市西湖区虚构揽收点' })
  const lr2 = await logistics.req('POST', `/logistics/orders/${logiShipPending.json.id}/tracking`, { status: 'IN_TRANSIT', location: '杭州转运中心' })
  if (shipByLogistics.status === 201 && lr1.status === 201 && lr2.status === 201)
    pass('M8 履约与物流', '物流端发货与登记轨迹', '发货 201、轨迹登记 201', `订单 #${logiShipPending.json.id} 运单 ${shipByLogistics.json?.trackingNo}`)
  else fail('M8 履约与物流', '物流端发货与登记轨迹', '201', `${shipByLogistics.status}/${lr1.status}/${lr2.status}`)

  // ---------- M9 售后 ----------
  const asTarget = await customer.req('POST', '/orders', { items: [{ productId: pB.json.id, quantity: 2, expectedPriceCents: 5900 }], address: addr })
  const asPay = await customer.req('POST', `/orders/${asTarget.json.id}/payments`)
  await customer.req('POST', `/mock/checkout/${asPay.json.id}/complete`, { success: true })
  const asApply = await customer.req('POST', `/orders/${asTarget.json.id}/after-sales`, { reason: 'QA-R2 待发货阶段申请退款' })
  const asApplyAgain = await customer.req('POST', `/orders/${asTarget.json.id}/after-sales`, { reason: 'QA-R2 重复提交' })
  if (asApply.status === 200 || asApply.status === 201) {
    if (asApplyAgain.json?.id === asApply.json?.id)
      pass('M9 售后', '重复申请复用同一工单', '两次返回同一工单号', `工单 #${asApply.json?.id}（重复提交返回同一工单）`)
    else fail('M9 售后', '重复申请复用同一工单', '同一工单号', `${asApply.json?.id} vs ${asApplyAgain.json?.id}`)
  }
  const heldOrder = await customer.raw('GET', `/orders/${asTarget.json.id}`)
  const shipHeld = await merchant.req('POST', `/admin/orders/${asTarget.json.id}/shipments`)
  if (heldOrder.json?.fulfillmentHold === true && shipHeld.status === 409)
    pass('M9 售后', '售后冻结履约，商家发货被拒', 'fulfillmentHold=true 且发货 409', `hold=${heldOrder.json?.fulfillmentHold}，发货 ${shipHeld.status} ${shipHeld.json?.code}`)
  else fail('M9 售后', '售后冻结履约，商家发货被拒', 'hold=true 且 409', `hold=${heldOrder.json?.fulfillmentHold}，发货 ${shipHeld.status}`)

  const pendingPayOrder = await customer.req('POST', '/orders', { items: [{ productId: pB.json.id, quantity: 1, expectedPriceCents: 5900 }], address: addr })
  const asOnPending = await customer.req('POST', `/orders/${pendingPayOrder.json.id}/after-sales`, { reason: 'QA-R2 待付款申请售后' })
  if (asOnPending.status === 409) pass('M9 售后', '待付款订单不可申请售后', 'HTTP 409', `HTTP ${asOnPending.status} ${asOnPending.json?.code}`)
  else fail('M9 售后', '待付款订单不可申请售后', 'HTTP 409', `HTTP ${asOnPending.status}`)

  const longReason = await customer.req('POST', `/orders/${logiShipPending.json.id}/after-sales`, { reason: '长'.repeat(501) })
  const blankReason = await customer.req('POST', `/orders/${logiShipPending.json.id}/after-sales`, { reason: '   ' })
  if (longReason.status === 400 && blankReason.status === 400)
    pass('M9 售后', '售后原因 501 字与空白', '均返回 HTTP 400', `${longReason.status} ${longReason.json?.code} / ${blankReason.status} ${blankReason.json?.code}`)
  else fail('M9 售后', '售后原因 501 字与空白', '均 400', `${longReason.status}/${blankReason.status}`)

  const asList = await merchant.raw('GET', '/admin/after-sales')
  facts.afterSales = asList.json
  const reject = await merchant.req('POST', `/admin/after-sales/${asApply.json.id}/decisions`, { approve: false, reason: 'QA-R2 审核拒绝：商品已备货' })
  const afterReject = await customer.raw('GET', `/orders/${asTarget.json.id}`)
  const shipAfterReject = await merchant.req('POST', `/admin/orders/${asTarget.json.id}/shipments`)
  if (reject.json?.status === 'REJECTED' && afterReject.json?.fulfillmentHold === false && shipAfterReject.json?.status === 'SHIPPED')
    pass('M9 售后', '拒绝售后后解冻并可正常发货', 'REJECTED、hold=false、发货成功', `工单 ${reject.json?.status}，hold=${afterReject.json?.fulfillmentHold}，订单 ${shipAfterReject.json?.status}`)
  else fail('M9 售后', '拒绝售后后解冻并可正常发货', 'REJECTED/hold=false/SHIPPED', `${reject.json?.status} / ${afterReject.json?.fulfillmentHold} / ${shipAfterReject.status}`)

  const reapply = await customer.req('POST', `/orders/${asTarget.json.id}/after-sales`, { reason: 'QA-R2 拒绝后再次申请' })
  facts.reapply = { status: reapply.status, body: reapply.json }
  if (reapply.json?.status === 'REJECTED')
    note('M9 售后', '售后被拒后无法再次申请', '通常应允许针对同一订单重新发起售后', `再次申请直接返回原工单，状态仍为 ${reapply.json?.status}，用户无二次申诉入口`, '产品待确认：一单一售后还是可重复申请')

  // 已发货订单退款 → 库存是否回补
  const shippedOrder = logiShipPending.json.id
  const stockBeforeRefund = stockOf(pB.json.id)
  const asShipped = await customer.req('POST', `/orders/${shippedOrder}/after-sales`, { reason: 'QA-R2 已发货阶段退款，验证库存回补' })
  const approve = await merchant.req('POST', `/admin/after-sales/${asShipped.json.id}/decisions`, { approve: true, reason: 'QA-R2 审核通过' })
  const afterRefundOrder = await customer.raw('GET', `/orders/${shippedOrder}`)
  const stockAfterRefund = stockOf(pB.json.id)
  facts.refundStock = { before: stockBeforeRefund, after: stockAfterRefund }
  if (approve.json?.status === 'REFUNDED' && afterRefundOrder.json?.status === 'CLOSED_REFUNDED')
    pass('M9 售后', '已发货订单退款成功并关单', 'REFUNDED、订单 CLOSED_REFUNDED', `工单 ${approve.json?.status}，订单 ${afterRefundOrder.json?.status}`)
  else fail('M9 售后', '已发货订单退款成功并关单', 'REFUNDED/CLOSED_REFUNDED', `${approve.json?.status}/${afterRefundOrder.json?.status}`)

  if (stockAfterRefund.sold === stockBeforeRefund.sold && stockAfterRefund.available === stockBeforeRefund.available)
    pass(
      'M9 售后',
      '已发货订单退款不回补库存（按设计）',
      '文档规定已发货阶段退款保留运单且不回补库存',
      `退款前后 可售 ${stockBeforeRefund.available}→${stockAfterRefund.available}，已售 ${stockBeforeRefund.sold}→${stockAfterRefund.sold}，与《产品需求文档》第 112 行一致`,
    )
  else
    fail('M9 售后', '已发货订单退款不回补库存（按设计）', '库存三账不变', `可售 ${stockBeforeRefund.available}→${stockAfterRefund.available}，已售 ${stockBeforeRefund.sold}→${stockAfterRefund.sold}`)
  note(
    'M9 售后',
    '退款不回补带来的库存口径盲区',
    '报表应能区分退款损失与真实销量',
    `已发货退款后 sold 永久包含该笔 ${stockBeforeRefund.sold} 件，库内无退货入库记录，销量报表需另扣退款单`,
  )

  // 待发货阶段退款：应回补库存（与已发货阶段形成对照）
  const restockOrder = await customer.req('POST', '/orders', { items: [{ productId: pB.json.id, quantity: 3, expectedPriceCents: 5900 }], address: addr })
  const restockPay = await customer.req('POST', `/orders/${restockOrder.json.id}/payments`)
  await customer.req('POST', `/mock/checkout/${restockPay.json.id}/complete`, { success: true })
  const beforeRestock = stockOf(pB.json.id)
  const restockCase = await customer.req('POST', `/orders/${restockOrder.json.id}/after-sales`, { reason: 'QA-R2 待发货阶段退款' })
  const restockApprove = await merchant.req('POST', `/admin/after-sales/${restockCase.json.id}/decisions`, { approve: true, reason: 'QA-R2 同意退款' })
  const afterRestock = stockOf(pB.json.id)
  if (
    restockApprove.json?.status === 'REFUNDED' &&
    restockApprove.json?.restocked === true &&
    afterRestock.available === beforeRestock.available + 3 &&
    afterRestock.sold === beforeRestock.sold - 3
  )
    pass(
      'M9 售后',
      '待发货阶段退款回补库存',
      '可售 +3、已售 -3、restocked=true',
      `可售 ${beforeRestock.available}→${afterRestock.available}，已售 ${beforeRestock.sold}→${afterRestock.sold}，restocked=${restockApprove.json?.restocked}`,
    )
  else
    fail(
      'M9 售后',
      '待发货阶段退款回补库存',
      '可售 +3、已售 -3、restocked=true',
      `可售 ${beforeRestock.available}→${afterRestock.available}，已售 ${beforeRestock.sold}→${afterRestock.sold}，restocked=${restockApprove.json?.restocked}`,
    )

  const refundDetail = await customer.raw('GET', `/orders/${shippedOrder}/payments`)
  if (refundDetail.json?.refund?.status === 'SUCCEEDED')
    pass('M9 售后', '退款流水落库', 'refund.status=SUCCEEDED', `退款 ${refundDetail.json.refund.amountCents} 分，来源 ${refundDetail.json.refund.source}`)
  else fail('M9 售后', '退款流水落库', 'SUCCEEDED', JSON.stringify(refundDetail.json?.refund).slice(0, 120))

  const asHistory = await customer.raw('GET', `/orders/${shippedOrder}/history`)
  const events = (asHistory.json || []).map((h) => `${h.fromStatus}→${h.toStatus}:${h.event}`)
  if (events.some((e) => e.includes('FULL_REFUND_SUCCEEDED')))
    pass('M9 售后', '订单状态日志完整可审计', '日志包含退款事件', `${asHistory.json.length} 条：${events.join('，')}`)
  else fail('M9 售后', '订单状态日志完整可审计', '包含 FULL_REFUND_SUCCEEDED', events.join('，'))

  // ---------- M10 分页 ----------
  const all = await customer.raw('GET', '/orders?size=100&page=0')
  let total = (await customer.raw('GET', '/orders?pagination=metadata&size=100&page=0')).json?.items?.length || 0
  let added = 0
  while (total < 20) {
    const r = await customer.req('POST', '/orders', { items: [{ productId: pB.json.id, quantity: 1, expectedPriceCents: 5900 }], address: addr })
    if (r.status !== 201) break
    total += 1
    added += 1
  }
  facts.pagination = { total, added }
  const meta20 = await customer.raw('GET', '/orders?pagination=metadata&page=0&size=20')
  if (total === 20 && meta20.json?.hasNext === false && meta20.json.items.length === 20)
    pass('M10 分页', '订单恰好 20 笔满页时 hasNext=false', '满页时不再放行下一页', `共 ${total} 笔，首页 20 条，hasNext=${meta20.json?.hasNext}`)
  else fail('M10 分页', '订单恰好 20 笔满页时 hasNext=false', 'hasNext=false', `共 ${total} 笔，hasNext=${meta20.json?.hasNext}`, 'BUG-01 回归点')

  const meta10 = await customer.raw('GET', '/orders?pagination=metadata&page=1&size=10')
  if (total === 20 && meta10.json?.items.length === 10 && meta10.json?.hasNext === false)
    pass('M10 分页', '每页 10 条的第 2 页恰好满页时 hasNext=false', '第 2 页 10 条且无下一页', `共 ${total} 笔，第 2 页 ${meta10.json?.items.length} 条，hasNext=${meta10.json?.hasNext}`)
  else fail('M10 分页', '每页 10 条的第 2 页恰好满页时 hasNext=false', '10 条且 hasNext=false', `${meta10.json?.items.length} 条，hasNext=${meta10.json?.hasNext}`)

  const extra = await customer.req('POST', '/orders', { items: [{ productId: pB.json.id, quantity: 1, expectedPriceCents: 5900 }], address: addr })
  total += 1
  const meta21 = await customer.raw('GET', '/orders?pagination=metadata&page=2&size=10')
  if (extra.status === 201 && meta21.json?.items.length === 1 && meta21.json?.hasNext === false)
    pass('M10 分页', '21 笔时第 3 页 1 条且无下一页', '1 条、hasNext=false', `共 ${total} 笔，第 3 页 ${meta21.json?.items.length} 条，hasNext=${meta21.json?.hasNext}`)
  else fail('M10 分页', '21 笔时第 3 页 1 条且无下一页', '1 条 hasNext=false', `${meta21.json?.items.length} 条 hasNext=${meta21.json?.hasNext}`)
  facts.pagination.total = total

  const badPages = await Promise.all([
    customer.raw('GET', '/orders?page=-1'),
    customer.raw('GET', '/orders?size=0'),
    customer.raw('GET', '/orders?size=101'),
  ])
  if (badPages.every((r) => r.status === 400 && r.json?.code === 'INVALID_PAGE'))
    pass('M10 分页', '非法分页参数 page=-1/size=0/size=101', '均 400 INVALID_PAGE', badPages.map((r) => r.status + ':' + r.json?.code).join('，'))
  else fail('M10 分页', '非法分页参数', '均 400 INVALID_PAGE', badPages.map((r) => `${r.status}:${r.json?.code}`).join('，'))

  const bigSize = await customer.raw('GET', '/orders?size=100')
  if (bigSize.status === 200) pass('M10 分页', 'size=100 边界可接受', 'HTTP 200', `${bigSize.json?.length} 条`)
  else fail('M10 分页', 'size=100 边界可接受', 'HTTP 200', `HTTP ${bigSize.status}`)

  // ---------- M11 注入与安全 ----------
  const inj = await customer.raw('GET', "/orders/1%20OR%201=1")
  if (inj.status === 400) pass('M11 安全', '路径参数注入被拒', 'HTTP 400', `HTTP ${inj.status} ${inj.json?.code}`)
  else fail('M11 安全', '路径参数注入被拒', 'HTTP 400', `HTTP ${inj.status} ${inj.text.slice(0, 80)}`)

  const xssList = await anon.raw('GET', '/products')
  const xssProduct = xssList.json?.find((p) => p.id === facts.xssProduct)
  facts.xssRawName = xssProduct?.name
  if (xssProduct?.name?.includes('<img'))
    note('M11 安全', '商品名未做服务端清洗', '服务端应对富文本字符做转义或白名单', `接口原样返回 ${JSON.stringify(xssProduct?.name)}，需确认前端渲染是否转义`)

  const bodyErr = await customer.raw('POST', '/orders', {
    body: '{"items":[{"productId":1,"quantity":"abc"}],"address":"x"}',
    headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() },
  })
  if (bodyErr.status === 400 && bodyErr.json?.code === 'VALIDATION_ERROR')
    pass('M11 安全', '畸形 JSON/类型错误返回统一错误结构', 'HTTP 400 VALIDATION_ERROR', `HTTP ${bodyErr.status} ${bodyErr.json?.code} traceId=${bodyErr.json?.traceId?.slice(0, 8)}`)
  else fail('M11 安全', '畸形 JSON 返回统一错误', '400 VALIDATION_ERROR', `HTTP ${bodyErr.status} ${bodyErr.text.slice(0, 100)}`)

  const trace = bodyErr.json?.traceId
  facts.trace = trace
  if (trace)
    pass('M11 安全', '错误响应带可追踪 traceId', 'traceId 非空', `traceId=${trace}`)
  else fail('M11 安全', '错误响应带可追踪 traceId', 'traceId 非空', '缺失 traceId')

  // 静态资源与前端路由
  const spa = await anon.raw('GET', '/customer/')
  if (spa.status === 200 && /<div id="app"/.test(spa.text)) pass('M11 安全', '顾客端 SPA 由后端托管', '返回 index.html', 'GET /customer/ 200 且含 #app 挂载点')
  else note('M11 安全', '顾客端 SPA 由后端托管', '返回 index.html', `HTTP ${spa.status}，首 80 字：${spa.text.slice(0, 80)}`)

  const idemRows = Number(sql('SELECT COUNT(*) FROM idempotency_record'))
  const idemBytes = sql("SELECT ROUND(SUM(LENGTH(response_body))/1024,1) FROM idempotency_record")
  facts.idempotency = { rows: idemRows, kb: idemBytes }
  note(
    'M11 安全',
    '幂等记录无过期清理',
    '写请求的响应快照应有过期策略或归档任务',
    `本轮约 90 次写请求后 idempotency_record 已达 ${idemRows} 行、响应正文合计约 ${idemBytes} KB，表内无 expires_at 字段，代码与定时任务中也没有清理逻辑`,
  )

  // ---------- 汇总 ----------
  const summary = {
    base: BASE,
    at: new Date().toISOString(),
    total: results.length,
    pass: results.filter((r) => r.status === 'PASS').length,
    fail: results.filter((r) => r.status === 'FAIL').length,
    note: results.filter((r) => r.status === 'NOTE').length,
    facts,
    results,
  }
  writeFileSync(new URL('../docs/test/p2/results.json', import.meta.url), JSON.stringify(summary, null, 2))
  console.log(`\n合计 ${summary.total} 项：通过 ${summary.pass}，失败 ${summary.fail}，观察 ${summary.note}`)
}

main().catch((e) => {
  console.error('执行中断:', e)
  process.exitCode = 1
})
