// 复核结算面板布局缺陷：加购后查看「确认结算」面板是否出现文字裁切与元素重叠。
import { chromium } from '../frontend/node_modules/playwright/index.mjs'

const browser = await chromium.launch({ channel: 'chrome' })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
const page = await ctx.newPage()

await page.goto('http://127.0.0.1:5173/#/login')
await page.getByPlaceholder('请输入用户账号').fill('customer')
await page.getByPlaceholder('请输入密码').fill('customer123')
await page.getByRole('button', { name: '登录商城' }).click()
await page.waitForURL('**#/products')
await page.waitForTimeout(800)

// 选两件商品，构造多行结算清单
for (const name of ['QA-R2-002 常规链路测试', 'QA-R2-005 库存调整测试']) {
  const card = page.getByRole('article').filter({ hasText: name }).first()
  await card.getByRole('button').first().click()
  await page.waitForTimeout(400)
}

await page.goto('http://127.0.0.1:5173/#/cart')
await page.waitForTimeout(1200)

const panel = page.locator('text=确认结算').locator('xpath=ancestor::*[contains(@class,"panel") or contains(@class,"summary") or contains(@class,"card")][1]')
const target = (await panel.count()) > 0 ? panel.first() : page.locator('body')
await target.screenshot({ path: 'docs/test/p2/_repro-settle-panel.png' })

const box = await target.boundingBox()
console.log('panel box', JSON.stringify(box))

// 逐个测量清单内文本元素，检测是否被裁切或互相重叠
const items = await target.locator('li, p, div, span, label').evaluateAll((els) =>
  els
    .filter((e) => e.children.length === 0 && e.textContent.trim())
    .map((e) => {
      const r = e.getBoundingClientRect()
      return { text: e.textContent.trim().slice(0, 40), top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) }
    })
    .filter((e) => e.h > 0),
)
console.log(JSON.stringify(items, null, 1))

// 检查滚动裁切：子元素是否超出父容器
const clipped = await target.evaluate((root) => {
  const out = []
  for (const el of root.querySelectorAll('*')) {
    const r = el.getBoundingClientRect()
    const p = el.parentElement?.getBoundingClientRect()
    if (!p || r.height === 0) continue
    if (r.bottom > p.bottom + 1 || r.top < p.top - 1) {
      out.push({
        tag: el.tagName,
        cls: el.className?.toString().slice(0, 40),
        text: el.textContent.trim().slice(0, 30),
        elBottom: Math.round(r.bottom),
        parentBottom: Math.round(p.bottom),
        overflow: Math.round(r.bottom - p.bottom),
      })
    }
  }
  return out
})
console.log('CLIPPED', JSON.stringify(clipped, null, 1))

await browser.close()
