// 截图脚本：驱动真实三端页面（Vite 开发服务器 5173/5174/5175）拍摄验收图。
// 用法：node scripts/qa-round2-shots.mjs
import { chromium } from '../frontend/node_modules/playwright/index.mjs'
import { mkdirSync, readFileSync } from 'node:fs'

const OUT = 'docs/test/p2'
const CUSTOMER = 'http://localhost:8080/customer'
const MERCHANT = 'http://localhost:8080/merchant'
const LOGISTICS = 'http://localhost:8080/logistics'
const ADDRESS = '浙江省杭州市西湖区测试路 1 号虚构收货点（收件人：测试顾客张三）'

mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome' })
const shot = async (page, name) => {
  await page.waitForTimeout(700)
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false })
  console.log('saved', name)
}

// ---------- 顾客端 ----------
const customerCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
const customer = await customerCtx.newPage()
await customer.goto(`${CUSTOMER}/#/login`)
await customer.getByPlaceholder('请输入用户账号').fill('customer')
await customer.getByPlaceholder('请输入密码').fill('customer123')
await customer.getByRole('button', { name: '登录商城' }).click()
await customer.waitForURL('**#/products')
await customer.waitForTimeout(1200)

// 加购两件商品：售罄商品不可点，选有货的
const cards = customer.locator('.product-card')
const count = await cards.count()
let added = 0
for (let i = 0; i < count && added < 2; i += 1) {
  const card = cards.nth(i)
  const text = await card.innerText()
  if (text.includes('暂时售罄') || text.includes('QA-R2-XSS')) continue
  const btn = card.getByRole('button', { name: '加购' })
  if (await btn.isDisabled()) continue
  await btn.click()
  await customer.waitForTimeout(600)
  added += 1
}
console.log('加购件数', added)

await customer.goto(`${CUSTOMER}/#/cart`)
await customer.waitForTimeout(1200)
await customer.locator('#address').fill(ADDRESS)
await customer.locator('#address').blur()
await shot(customer, '01-顾客购物车与结算')

// 商品列表：观察含尖括号的商品名渲染
await customer.goto(`${CUSTOMER}/#/products`)
await customer.waitForTimeout(1200)
await shot(customer, '08-商品列表含尖括号商品名渲染')

// 订单列表
await customer.goto(`${CUSTOMER}/#/orders`)
await customer.waitForTimeout(1500)
await shot(customer, '02-顾客订单列表')

// 分页翻到末页
for (let i = 0; i < 12; i += 1) {
  const next = customer.getByRole('button', { name: '下一页' })
  if (await next.isDisabled()) break
  await next.click()
  await customer.waitForTimeout(700)
}
await customer.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
await shot(customer, '03-订单末页下一页已禁用')

// 已妥投订单的物流轨迹（订单号 5）
await customer.evaluate(() => window.scrollTo(0, 0))
for (let i = 0; i < 12; i += 1) {
  const prev = customer.getByRole('button', { name: '上一页' })
  if (await prev.isDisabled()) break
  await prev.click()
  await customer.waitForTimeout(500)
}
const demoOrder = readFileSync(new URL('../.qa-last-order', import.meta.url), 'utf8').trim()
const target = customer.locator('.order-card').filter({ hasText: `订单号 ${demoOrder}` }).first()
if (await target.count()) {
  await target.getByRole('button', { name: '查看物流' }).click()
  await customer.waitForTimeout(1200)
  await shot(customer, '06-顾客物流轨迹四节点')
  await customer.keyboard.press('Escape')
}

// ---------- 商家端 ----------
const merchantCtx = await browser.newContext({ viewport: { width: 1680, height: 950 }, deviceScaleFactor: 1.6 })
const merchant = await merchantCtx.newPage()
await merchant.goto(`${MERCHANT}/#/products`)
await merchant.waitForTimeout(1200)
if (await merchant.locator('input[autocomplete="current-password"]').isVisible()) {
  await merchant.locator('input[autocomplete="username"]').fill('merchant')
  await merchant.locator('input[autocomplete="current-password"]').fill('merchant123')
  await merchant.getByRole('button', { name: '登录工作台' }).click()
  await merchant.waitForTimeout(1800)
}
await merchant.goto(`${MERCHANT}/#/orders`)
await merchant.waitForTimeout(1800)
await merchant.evaluate(() => {
  document.documentElement.style.zoom = '0.5'
})
await merchant.waitForTimeout(900)
await shot(merchant, '04-商家订单履约与运单号')

await merchant.goto(`${MERCHANT}/#/after-sales`)
await merchant.waitForTimeout(1800)
await merchant.evaluate(() => {
  document.documentElement.style.zoom = '0.8'
})
await merchant.waitForTimeout(700)
await shot(merchant, '07-商家售后工单列表')

// ---------- 物流端 ----------
const logisticsCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
const logistics = await logisticsCtx.newPage()
await logistics.goto(`${LOGISTICS}/`)
await logistics.waitForTimeout(800)
if (await logistics.locator('#login').isVisible()) {
  await logistics.fill('input[name="username"]', 'logistics')
  await logistics.fill('input[name="password"]', 'logistics123')
  await logistics.getByRole('button', { name: '登录物流工作台' }).click()
  await logistics.waitForTimeout(1500)
}
await logistics.fill('#order-no', '19')
await logistics.getByRole('button', { name: '查询订单' }).click()
await logistics.waitForTimeout(1500)
const trackingForm = logistics.locator('form#tracking')
if (await trackingForm.isVisible()) {
  await trackingForm.locator('select[name="status"]').selectOption({ index: 1 })
  await trackingForm.locator('input[name="location"]').fill('杭州市西湖区虚构揽收点')
  await trackingForm.getByRole('button', { name: '保存物流节点' }).click()
  await logistics.waitForTimeout(1500)
}
await logistics.evaluate(() => window.scrollBy(0, 260))
await shot(logistics, '05-物流工作台登记回执')

await browser.close()
console.log('done')
