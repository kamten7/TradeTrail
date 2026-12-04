// 从浏览器验证交易闭环及响应丢失后的幂等恢复。
import { test, expect, type APIRequestContext } from '@playwright/test'
import { randomUUID } from 'node:crypto'

const baseUrl = process.env.COURSE_URL || 'http://127.0.0.1:8080'
const splitHost =
  process.env.TRADETRAIL_SPLIT_TEST_HOST ?? (process.env.COURSE_URL ? undefined : '127.0.0.1')
const splitUrl = (port: number) => 'http://' + splitHost + ':' + port
const merchantUrl = splitHost ? splitUrl(5174) + '/' : baseUrl + '/merchant/'
const customerUrl = splitHost ? splitUrl(5173) + '/' : baseUrl + '/customer/'
const logisticsUrl = splitHost ? splitUrl(5175) + '/' : baseUrl + '/logistics/'
const merchantApi = splitHost ? splitUrl(5174) + '/api/merchant' : baseUrl
const logisticsApi = splitHost ? splitUrl(5175) + '/api/logistics' : baseUrl

test('three roles complete checkout, delivery and refund', async ({ browser }) => {
  const merchantContext = await browser.newContext()
  const customerContext = splitHost
    ? merchantContext
    : await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      })
  const logisticsContext = splitHost ? merchantContext : await browser.newContext()
  const logistics = await logisticsContext.newPage()
  const merchant = await merchantContext.newPage()
  const customer = await customerContext.newPage()
  await customer.setViewportSize({ width: 390, height: 844 })
  const errors: string[] = []
  merchant.on('pageerror', (e) => errors.push(e.message))
  customer.on('pageerror', (e) => errors.push(e.message))
  logistics.on('pageerror', (e) => errors.push(e.message))
  await merchant.goto(merchantUrl)
  await expect(merchant.getByRole('heading', { name: '欢迎回到商迹' })).toBeVisible()
  await merchant.screenshot({ path: 'test-results/merchant-login.png', fullPage: true })
  await merchant.getByLabel('登录密码').fill('wrong')
  await merchant.getByRole('button', { name: '登录工作台' }).click()
  await expect(merchant.getByText('账号或密码不正确')).toBeVisible()
  await merchant.getByLabel('登录密码').fill('merchant123')
  await merchant.getByRole('button', { name: '登录工作台' }).click()
  await expect(merchant.getByRole('heading', { name: '商品与库存' })).toBeVisible()
  await merchant.getByRole('button', { name: '＋ 新建商品' }).click()
  const productName = '验收商品 ' + Date.now()
  await merchant.getByLabel('商品名称', { exact: true }).fill(productName)
  await merchant.getByLabel('商品描述').fill('手工制作 · 标准款')
  await merchant.getByLabel('初始库存').fill('8')
  await merchant.getByText('保存为草稿', { exact: true }).click()
  await merchant.getByRole('button', { name: '创建并上架' }).click()
  const row = merchant.getByRole('row').filter({ hasText: productName })
  await expect(row).toBeVisible()
  await expect(row.getByText('已上架')).toBeVisible()
  await expect(merchant.locator('.el-overlay:visible')).toHaveCount(0)
  await merchant.screenshot({
    path: 'test-results/merchant-products.png',
    fullPage: true,
    animations: 'disabled',
  })

  await customer.goto(customerUrl)
  await expect(customer.getByRole('heading', { name: '店铺好物' })).toBeVisible()
  await customer.getByRole('searchbox').fill(productName)
  await customer.getByRole('button', { name: '加购' }).click()
  await customer.getByPlaceholder('请输入密码').fill('customer123')
  await customer.getByRole('button', { name: '登录商城' }).click()
  await expect(customer.getByRole('heading', { name: '我的购物车' })).toBeVisible()
  await customer.goto(customerUrl + '#/products')
  await customer.getByRole('searchbox').fill(productName)
  await customer.getByRole('button', { name: '加购' }).click()
  await expect(customer.getByText('已加入购物车')).toBeVisible()
  await customer.goto(customerUrl + '#/cart')
  await expect(customer.getByText(productName).first()).toBeVisible()
  await customer
    .getByPlaceholder('请填写收货人、联系电话和详细地址')
    .fill('测试收件人，测试电话，香港测试地址')
  const checkoutKeys: string[] = []
  await customer.route('**/cart/checkout', async (route) => {
    checkoutKeys.push(route.request().headers()['idempotency-key'])
    if (checkoutKeys.length === 1) {
      await route.fetch()
      await route.abort('connectionreset')
    } else await route.continue()
  })
  await customer.getByRole('button', { name: '确认下单' }).click()
  await expect(customer.getByRole('alert')).toContainText('暂时无法连接商城服务')
  await customer.getByRole('button', { name: '确认下单' }).click()
  await expect(customer.getByRole('heading', { name: '我的订单' })).toBeVisible()
  expect(checkoutKeys).toHaveLength(2)
  expect(checkoutKeys[0]).toBeTruthy()
  expect(checkoutKeys[1]).toBe(checkoutKeys[0])
  const order = customer.locator('.order-card').filter({ hasText: productName })
  await expect(order).toHaveCount(1)
  await order.getByRole('button', { name: '立即付款' }).click()
  await customer.getByRole('button', { name: '确认付款' }).click()
  await expect(order.getByText('待发货', { exact: true })).toBeVisible({ timeout: 30000 })
  await customer.screenshot({ path: 'test-results/customer-orders-mobile.png', fullPage: true })

  await merchant.getByRole('link', { name: '订单履约', exact: true }).click()
  const orderRow = merchant.getByRole('row').filter({ hasText: productName })
  const orderNo = (await orderRow.getByText(/^订单号 /).innerText()).replace('订单号 ', '')
  await merchant.getByRole('textbox', { name: '搜索订单' }).fill(orderNo)
  const shipmentStatus = orderRow.getByText('待发货', { exact: true })
  for (const width of [1280, 1440, 1680]) {
    await merchant.setViewportSize({ width, height: 880 })
    await expect(orderRow.getByText('订单号 ' + orderNo)).toBeInViewport({ ratio: 1 })
    await expect(shipmentStatus).toBeInViewport({ ratio: 1 })
    await expect
      .poll(() =>
        shipmentStatus.evaluate((element) => {
          const { x, y, width, height } = element.getBoundingClientRect()
          return element.contains(document.elementFromPoint(x + width / 2, y + height / 2))
        }),
      )
      .toBe(true)
    await expect(orderRow.getByRole('button', { name: '发货', exact: true })).toBeInViewport({
      ratio: 1,
    })
  }
  await orderRow.getByRole('button', { name: '发货', exact: true }).click()
  await merchant.getByRole('button', { name: '确认发货' }).click()
  await expect(orderRow.getByText('已发货', { exact: true })).toBeVisible()
  const trackingNo = await orderRow.getByText(/^MOCK-/).innerText()
  const shipmentDialog = merchant.getByRole('dialog', { name: '物流详情' })
  await expect(shipmentDialog).toContainText(trackingNo)
  await expect(shipmentDialog).toContainText('等待揽收')
  await logistics.goto(logisticsUrl)
  await logistics.getByLabel('账号').fill('logistics')
  await logistics.getByLabel('密码').fill('logistics123')
  await logistics.getByRole('button', { name: '登录物流工作台' }).click()
  await logistics.getByRole('searchbox', { name: '订单号' }).fill(orderNo)
  await logistics.getByRole('button', { name: '查询订单' }).click()
  const logisticsDetail = logistics.getByRole('region', { name: '订单详情' })
  await expect(logisticsDetail).toContainText(trackingNo)
  await expect(logisticsDetail).toContainText('已发货')
  await logistics.getByLabel('节点').selectOption('DELIVERED')
  await logistics.getByLabel('地点').fill('校内驿站')
  await logistics.getByRole('button', { name: '保存物流节点' }).click()
  await expect(logistics.getByRole('status')).toContainText('已保存订单号 ' + orderNo)
  await expect(logisticsDetail.locator('#shipment-status')).toHaveText('已妥投')
  await expect(logistics.getByRole('button', { name: '保存物流节点' })).toBeHidden()
  await logistics.screenshot({ path: 'test-results/logistics-tracking.png', fullPage: true })
  await customer.getByRole('button', { name: '刷新', exact: true }).click()
  await order.getByRole('button', { name: '查看物流' }).click()
  await expect(customer.getByText('校内驿站')).toBeVisible()
  await shipmentDialog.getByRole('button', { name: '刷新物流' }).click()
  await expect(shipmentDialog).toContainText('校内驿站')
  await expect(shipmentDialog).toContainText('已妥投')
  await shipmentDialog.getByRole('button', { name: '关闭', exact: true }).last().click()
  await customer.locator('.van-popup__close-icon').click()
  await customer.getByRole('button', { name: '刷新', exact: true }).click()
  await order.getByRole('button', { name: '确认收货' }).click()
  await customer.getByRole('button', { name: '确认', exact: true }).click()
  await expect(order.getByText('已完成', { exact: true })).toBeVisible()
  await order.getByRole('button', { name: '申请售后' }).click()
  const reason = '验收退款 ' + Date.now()
  await customer.getByPlaceholder('请描述需要售后的原因').fill(reason)
  await customer.getByRole('button', { name: '提交', exact: true }).click()
  await expect(order.getByText('待审核', { exact: true })).toBeVisible()
  await merchant.getByRole('link', { name: '售后管理', exact: true }).click()
  const caseRow = merchant.getByRole('row').filter({ hasText: reason })
  await caseRow.getByRole('button', { name: '审核申请' }).click()
  await merchant.getByPlaceholder('请填写清晰的处理理由').fill('同意模拟整单退款')
  await merchant.getByRole('button', { name: '确认审核' }).click()
  await expect(caseRow.getByText('退款完成', { exact: true })).toBeVisible()
  await customer.getByRole('button', { name: '刷新', exact: true }).click()
  await expect(order.getByText('退款完成', { exact: true })).toBeVisible()
  await expect(order.getByText('已完成', { exact: true })).toBeVisible()
  await expect(caseRow.getByText('退款完成', { exact: true })).toBeVisible()
  await merchant.screenshot({ path: 'test-results/merchant-after-sales.png', fullPage: true })
  await customer.screenshot({ path: 'test-results/customer-refund-mobile.png', fullPage: true })
  expect(errors).toEqual([])
  const overflow = await customer.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  )
  expect(overflow).toBe(false)
  if (splitHost) {
    const checkSession = async (port: number, role: string, user = role) => {
      const response = await merchantContext.request.get(
        splitUrl(port) + '/api/' + role + '/session',
      )
      await expect(response).toBeOK()
      expect((await response.json()).user).toBe(user)
    }
    await checkSession(5173, 'customer')
    await checkSession(5174, 'merchant')
    await checkSession(5175, 'logistics')
    await logistics.getByRole('button', { name: '退出登录' }).click()
    await expect(logistics.getByRole('button', { name: '登录物流工作台' })).toBeVisible()
    await checkSession(5175, 'logistics', '')
    await checkSession(5173, 'customer')
    await checkSession(5174, 'merchant')
  } else {
    await logisticsContext.close()
    await customerContext.close()
  }
  await merchantContext.close()
})

async function loginForApi(request: APIRequestContext, username: string, password: string) {
  const { csrfToken } = await (await request.get(baseUrl + '/session')).json()
  await expect(
    await request.post(baseUrl + '/login', {
      headers: { 'X-XSRF-TOKEN': csrfToken },
      form: { username, password },
    }),
  ).toBeOK()
  return async () => ({
    'X-XSRF-TOKEN': (await (await request.get(baseUrl + '/session')).json()).csrfToken as string,
    'Idempotency-Key': randomUUID(),
  })
}

test('order creation replays the current order for both checkout entry points', async ({
  browser,
}) => {
  const merchant = await browser.newContext()
  const customer = await browser.newContext()
  const merchantHeaders = await loginForApi(merchant.request, 'merchant', 'merchant123')
  const customerHeaders = await loginForApi(customer.request, 'customer', 'customer123')
  const createdProduct = await merchant.request.post(baseUrl + '/admin/products', {
    headers: await merchantHeaders(),
    data: { name: '幂等复测 ' + Date.now(), priceCents: 499, initialStock: 2, published: true },
  })
  await expect(createdProduct).toBeOK()
  const { id: productId } = await createdProduct.json()
  const data = {
    address: '幂等复测地址',
    items: [{ productId, quantity: 1, expectedPriceCents: 499 }],
  }

  for (const path of ['/orders', '/cart/checkout']) {
    if (path === '/cart/checkout') {
      await expect(
        await customer.request.post(baseUrl + '/cart/items', {
          headers: await customerHeaders(),
          data: { productId, quantity: 1 },
        }),
      ).toBeOK()
    }
    const headers = await customerHeaders()
    const created = await customer.request.post(baseUrl + path, { headers, data })
    await expect(created).toBeOK()
    const initial = await created.json()
    expect(initial.status).toBe('PENDING_PAYMENT')
    const orderPath = baseUrl + '/orders/' + initial.id
    const payment = await customer.request.post(orderPath + '/payments', {
      headers: await customerHeaders(),
    })
    await expect(payment).toBeOK()
    const { id: paymentId } = await payment.json()
    await expect(
      await customer.request.post(baseUrl + '/mock/checkout/' + paymentId + '/complete', {
        headers: await customerHeaders(),
        data: { success: true },
      }),
    ).toBeOK()
    await expect
      .poll(async () => (await (await customer.request.get(orderPath)).json()).status)
      .toBe('AWAITING_SHIPMENT')
    const replay = await customer.request.post(baseUrl + path, { headers, data })
    expect(replay.status()).toBe(path === '/orders' ? 201 : 200)
    expect(replay.headers()['location']).toBe(created.headers()['location'])
    const current = await (await customer.request.get(orderPath)).json()
    expect(await replay.json()).toEqual(current)
    const conflict = await customer.request.post(baseUrl + path, {
      headers,
      data: { ...data, address: '改动后的地址' },
    })
    expect(conflict.status()).toBe(409)
    expect((await conflict.json()).code).toBe('IDEMPOTENCY_CONFLICT')
  }
  await merchant.close()
  await customer.close()
})

test('logistics ships paid orders and retries expired CSRF with the original request key', async ({
  browser,
  page: logistics,
}) => {
  const merchant = await browser.newContext()
  const customer = await browser.newContext()
  const merchantHeaders = await loginForApi(merchant.request, 'merchant', 'merchant123')
  const customerHeaders = await loginForApi(customer.request, 'customer', 'customer123')
  const productResponse = await merchant.request.post(baseUrl + '/admin/products', {
    headers: await merchantHeaders(),
    data: { name: '物流验收 ' + Date.now(), priceCents: 999, initialStock: 2, published: true },
  })
  await expect(productResponse).toBeOK()
  const { id: productId } = await productResponse.json()
  const orderResponse = await customer.request.post(baseUrl + '/orders', {
    headers: await customerHeaders(),
    data: { address: '物流验收地址', items: [{ productId, quantity: 1, expectedPriceCents: 999 }] },
  })
  await expect(orderResponse).toBeOK()
  const { id: orderNo } = await orderResponse.json()
  const backendOrderPath = baseUrl + '/logistics/orders/' + orderNo
  const path = logisticsApi + '/logistics/orders/' + orderNo
  expect((await customer.request.get(backendOrderPath)).status()).toBe(403)
  expect((await merchant.request.get(backendOrderPath)).status()).toBe(403)

  await logistics.setViewportSize({ width: 390, height: 844 })
  await logistics.goto(logisticsUrl)
  await logistics.getByLabel('账号').fill('logistics')
  await logistics.getByLabel('密码').fill('logistics123')
  await logistics.getByRole('button', { name: '登录物流工作台' }).click()
  const search = logistics.getByRole('searchbox', { name: '订单号' })
  await search.fill('#' + orderNo)
  await logistics.getByRole('button', { name: '查询订单' }).click()
  await expect(logistics.locator('#detail-status')).toHaveText('待支付')
  await expect(logistics.getByRole('button', { name: '执行发货' })).toBeHidden()
  const { csrfToken } = await (await logistics.request.get(logisticsApi + '/session')).json()
  const rejectedShip = await logistics.request.post(path + '/shipments', {
    headers: { 'X-XSRF-TOKEN': csrfToken, 'Idempotency-Key': randomUUID() },
  })
  expect(rejectedShip.status()).toBe(409)
  expect((await rejectedShip.json()).code).toBe('ORDER_TRANSITION_DENIED')

  const paymentResponse = await customer.request.post(
    baseUrl + '/orders/' + orderNo + '/payments',
    {
      headers: await customerHeaders(),
    },
  )
  await expect(paymentResponse).toBeOK()
  const { id: paymentId } = await paymentResponse.json()
  await expect(
    await customer.request.post(baseUrl + '/mock/checkout/' + paymentId + '/complete', {
      headers: await customerHeaders(),
      data: { success: true },
    }),
  ).toBeOK()
  await expect
    .poll(async () => (await (await logistics.request.get(path)).json()).orderStatus)
    .toBe('AWAITING_SHIPMENT')
  await logistics.getByRole('button', { name: '刷新列表' }).click()
  await logistics.getByRole('button', { name: '查看订单号 ' + orderNo, exact: true }).click()
  await logistics.getByRole('button', { name: '执行发货' }).click()
  await logistics.getByRole('button', { name: '确认发货' }).click()
  await expect(logistics.locator('#shipment-status')).toHaveText('等待揽收')
  const trackingNo = await logistics.locator('#tracking-number').innerText()
  expect(trackingNo).toMatch(/^MOCK-/)
  const retryShip = await logistics.request.post(path + '/shipments', {
    headers: { 'X-XSRF-TOKEN': csrfToken, 'Idempotency-Key': randomUUID() },
  })
  await expect(retryShip).toBeOK()
  expect((await retryShip.json()).trackingNo).toBe(trackingNo)
  for (const [status, expectedStatus, code] of [
    ['FLYING', 400, 'INVALID_TRACKING_EVENT'],
    ['RESUMED', 409, 'TRACKING_TRANSITION_DENIED'],
  ] as const) {
    const rejected = await logistics.request.post(path + '/tracking', {
      headers: { 'X-XSRF-TOKEN': csrfToken, 'Idempotency-Key': randomUUID() },
      data: { status, location: '测试地点' },
    })
    expect(rejected.status()).toBe(expectedStatus)
    expect((await rejected.json()).code).toBe(code)
  }
  const history = await customer.request.get(baseUrl + '/orders/' + orderNo + '/history')
  expect(
    (await history.json()).filter(
      (entry: { event: string }) => entry.event === 'SHIPMENT_ACCEPTED',
    ),
  ).toEqual([expect.objectContaining({ actor: 'logistics' })])

  const attempts: string[] = []
  await logistics.route(path + '/tracking', async (route) => {
    const headers = route.request().headers()
    attempts.push(headers['idempotency-key'])
    await route.continue({
      headers:
        attempts.length === 1 ? { ...headers, 'x-xsrf-token': 'expired-test-token' } : headers,
    })
  })
  await logistics.getByLabel('节点').selectOption('IN_TRANSIT')
  await logistics.getByLabel('地点').fill('物流分拨中心')
  await logistics.getByRole('button', { name: '保存物流节点' }).click()
  await expect(logistics.getByRole('status')).toContainText('已保存订单号 ' + orderNo)
  await expect(logistics.locator('#shipment-status')).toHaveText('运输中')
  await expect(logistics.locator('#timeline > li')).toHaveCount(1)
  expect(attempts).toHaveLength(2)
  expect(attempts[0]).toBeTruthy()
  expect(attempts[1]).toBe(attempts[0])
  expect(await logistics.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
    true,
  )
  await merchant.close()
  await customer.close()
})

test('merchant returns to sign-in when another role takes over its browser session', async ({
  page,
}) => {
  await page.goto(merchantUrl)
  await page.getByLabel('登录密码').fill('merchant123')
  await page.getByRole('button', { name: '登录工作台' }).click()
  await page.getByRole('link', { name: '售后管理', exact: true }).click()
  await expect(page.getByRole('heading', { name: '售后管理' })).toBeVisible()

  const sessionResponse = await page.request.get(merchantApi + '/session')
  const { csrfToken } = await sessionResponse.json()
  const switched = await page.request.post(merchantApi + '/login', {
    headers: { 'X-XSRF-TOKEN': csrfToken },
    form: { username: 'customer', password: 'customer123' },
  })
  expect(switched.ok()).toBe(true)

  const denial = page.waitForResponse(
    (response) =>
      response.url().includes('/admin/after-sales?') && response.request().method() === 'GET',
  )
  await page.getByRole('button', { name: '刷新进度' }).click()
  const response = await denial
  expect(response.status()).toBe(403)
  expect((await response.json()).code).toBe('FORBIDDEN')
  await expect(page.getByRole('heading', { name: '欢迎回到商迹' })).toBeVisible()
  await expect(page.getByText('当前浏览器登录的是其他角色，请使用商家账号登录。')).toBeVisible()

  await page.getByLabel('登录密码').fill('merchant123')
  await page.getByRole('button', { name: '登录工作台' }).click()
  await expect(page.getByRole('heading', { name: '售后管理' })).toBeVisible()
  await expect(page.getByRole('button', { name: '重新加载' })).toHaveCount(0)

  const missingToken = await page.request.post(merchantApi + '/session/logout')
  expect(missingToken.status()).toBe(403)
  expect((await missingToken.json()).code).toBe('CSRF_INVALID')
})

test('network failure is recoverable and does not expose Failed to fetch', async ({ page }) => {
  await page.route('**/session', (route) => route.abort('connectionrefused'))
  await page.goto(merchantUrl)
  await expect(page.getByText('暂时无法连接商城服务，请确认服务已启动后重试。')).toBeVisible()
  await expect(page.getByRole('button', { name: '重新检查连接' })).toBeVisible()
  await expect(page.getByText('Failed to fetch')).toHaveCount(0)
  await page.unroute('**/session')
  await page.getByRole('button', { name: '重新检查连接' }).click()
  await expect(page.getByText('暂时无法连接商城服务，请确认服务已启动后重试。')).toHaveCount(0)
})

test('checkout address stays below every quoted item on narrow and desktop screens', async ({
  page,
}) => {
  let count = 1
  await page.route('**/session', (route) =>
    route.fulfill({
      json: { user: 'customer', roles: ['ROLE_CUSTOMER'], csrfToken: 'test-token' },
    }),
  )
  await page.route('**/products', (route) => route.fulfill({ json: [] }))
  await page.route('**/cart/items', (route) =>
    route.fulfill({
      json: Array.from({ length: count }, (_, index) => ({
        id: index + 1,
        productId: index + 1,
        quantity: 1,
        selected: true,
      })),
    }),
  )
  await page.route('**/cart/quote', (route) =>
    route.fulfill({
      json: Array.from({ length: count }, (_, index) => ({
        productId: index + 1,
        productName: '结算复测商品 ' + (index + 1),
        quantity: 1,
        unitPriceCents: 1200,
        subtotalCents: 1200,
        available: true,
      })),
    }),
  )
  await page.goto(customerUrl + '#/cart')
  for (const width of [375, 960]) {
    await page.setViewportSize({ width, height: 812 })
    for (count = 1; count <= 8; count += 1) {
      await page.reload()
      const lines = page.locator('.checkout-line')
      await expect(lines).toHaveCount(count)
      const address = await page.locator('.checkout-address').boundingBox()
      const lastLine = await lines.last().boundingBox()
      expect(address!.y - (lastLine!.y + lastLine!.height)).toBeGreaterThanOrEqual(8)
    }
  }
})

test('customer login page fits a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto(customerUrl + '#/login')
  await expect(page.getByRole('heading', { name: '欢迎来到商迹' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
  await page.screenshot({ path: 'test-results/customer-login-mobile.png', fullPage: true })
})
