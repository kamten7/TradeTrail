const byId = (id) => document.getElementById(id)
const apiPrefix = typeof __TRADETRAIL_API_PREFIX__ === 'undefined' ? '' : __TRADETRAIL_API_PREFIX__
if (apiPrefix) {
  for (const [role, port] of [['customer', '5173'], ['merchant', '5174']]) {
    const url = new URL(window.location.origin)
    url.port = port
    byId(role + '-link').href = url.href
  }
}
const login = byId('login')
const logout = byId('logout')
const lookup = byId('lookup')
const orderNoInput = byId('order-no')
const retrySession = byId('retry-session')
const tracking = byId('tracking')
const trackingStatus = tracking.elements.namedItem('status')
const trackingLocation = tracking.elements.namedItem('location')
const confirmShipping = byId('confirm-shipping')

const isOperator = (session) => session.roles.includes('ROLE_LOGISTICS_OPERATOR')
const states = {
  PENDING_PAYMENT: '待支付',
  AWAITING_SHIPMENT: '待发货',
  SHIPPED: '已发货',
  COMPLETED: '已完成',
  CLOSED_UNPAID: '已关闭',
  CLOSED_REFUNDED: '已退款关闭',
  CREATED: '等待揽收',
  PICKED_UP: '已揽收',
  IN_TRANSIT: '运输中',
  OUT_FOR_DELIVERY: '派送中',
  DELIVERED: '已妥投',
  EXCEPTION: '物流异常',
  RESUMED: '恢复运输',
}
const label = (status) => states[status] || status
const timeFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'medium' })
const pending = new Map()
let selected = null
let busy = false

function announce(message = '', failure = false) {
  const result = byId('result')
  result.textContent = message
  result.toggleAttribute('data-error', failure)
  result.hidden = !message
}

async function request(path, options) {
  let response
  try {
    response = await fetch(apiPrefix + path, { cache: 'no-store', signal: AbortSignal.timeout(15000), ...options })
  } catch {
    throw new Error('连接服务失败，请稍后重试。')
  }
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(body?.message || '操作失败，请稍后重试。')
    error.code = body?.code
    error.status = response.status
    throw error
  }
  if (body === null) throw new Error('服务响应不完整，请重试。')
  return body
}

async function session() {
  const data = await request('/session')
  login.hidden = isOperator(data)
  logout.hidden = !data.user
  byId('workspace').hidden = !isOperator(data)
  retrySession.hidden = true
  if (!isOperator(data)) {
    renderOrder(null)
    renderQueue([])
    lookup.reset()
    pending.clear()
  }
  return data
}

// 保留未确认写入的请求号。会话令牌失效时，获取新令牌后使用原请求号重试。
async function write(path, body, { requireOperator = true, idempotent = true } = {}) {
  const identity = path + ' ' + (body?.toString() || '')
  if (idempotent && !pending.has(identity)) {
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    pending.set(identity, Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(''))
  }
  const key = pending.get(identity)
  const send = async () => {
    const current = await session()
    if (requireOperator && !isOperator(current)) {
      throw new Error('物流会话已变更，请使用物流账号重新登录。')
    }
    return request(path, {
      method: 'POST',
      headers: {
        'X-XSRF-TOKEN': current.csrfToken,
        ...(key && { 'Idempotency-Key': key }),
        ...(typeof body === 'string' && { 'Content-Type': 'application/json' }),
      },
      body,
    })
  }
  try {
    const result = await send().catch((error) => {
      if (error.code === 'CSRF_INVALID') return send()
      throw error
    })
    pending.delete(identity)
    return result
  } catch (error) {
    if (error.status >= 400 && error.status < 500) pending.delete(identity)
    throw error
  }
}

async function run(action) {
  if (busy) return
  busy = true
  const controls = document.querySelectorAll('input, select, button')
  for (const control of controls) control.disabled = true
  announce()
  try {
    await action()
  } catch (error) {
    if (error.status === 401 || error.code === 'FORBIDDEN') {
      await session().catch(() => { retrySession.hidden = false })
    }
    announce(error.message, true)
  } finally {
    busy = false
    for (const control of controls) control.disabled = false
  }
}

function setText(id, value) {
  byId(id).textContent = value
}

function highlightSelected() {
  for (const row of byId('queue-rows').rows) {
    row.toggleAttribute('data-selected', row.dataset.orderNo === selected?.orderNo)
  }
}

function renderQueue(orders) {
  const rows = orders.map((order) => {
    const row = document.createElement('tr')
    row.dataset.orderNo = order.orderNo
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'order-link number'
    button.textContent = order.orderNo
    button.setAttribute('aria-label', '查看订单号 ' + order.orderNo)
    button.addEventListener('click', () => run(() => findOrder(order.orderNo)))
    row.insertCell().append(button)
    row.insertCell().textContent = label(order.orderStatus) + (order.fulfillmentHold ? ' · 售后处理中' : '')
    row.insertCell().textContent = order.shipmentStatus ? label(order.shipmentStatus) : '未生成运单'
    return row
  })
  byId('queue-rows').replaceChildren(...rows)
  byId('queue-table').hidden = rows.length === 0
  setText('queue-message', rows.length ? '' : '暂无履约订单，可输入订单号查询。')
  highlightSelected()
}

async function loadQueue() {
  setText('queue-message', '正在加载订单…')
  try {
    renderQueue(await request('/logistics/orders'))
  } catch (error) {
    setText('queue-message', '订单列表加载失败，请点击刷新列表。')
    throw error
  }
}

function renderTimeline(timeline) {
  const nodes = timeline.slice().reverse().map((node) => {
    const item = document.createElement('li')
    const status = document.createElement('strong')
    const location = document.createElement('p')
    const time = document.createElement('time')
    status.textContent = label(node.status)
    location.textContent = node.location
    time.dateTime = node.occurredAt + 'Z'
    time.textContent = timeFormat.format(new Date(time.dateTime))
    item.append(status, location, time)
    return item
  })
  byId('timeline').replaceChildren(...nodes)
  byId('timeline-empty').hidden = nodes.length > 0
}

function renderOrder(order) {
  selected = order
  byId('order-detail').hidden = !order
  confirmShipping.hidden = true
  byId('ship').hidden = false
  highlightSelected()
  if (!order) return

  const { shipment, timeline } = order.logistics
  setText('detail-number', order.orderNo)
  setText('detail-status', label(order.orderStatus))
  setText('shipment-status', shipment ? label(shipment.status) : '未生成运单')
  setText('tracking-number', shipment?.trackingNo || order.trackingNo || '未生成')
  setText('address', order.address || '暂无收货信息')
  setText('hold-message', order.orderStatus === 'AWAITING_SHIPMENT' ? '售后处理中，发货已暂停。' : '售后处理中。')
  byId('hold-message').hidden = !order.fulfillmentHold
  byId('shipment-actions').hidden = order.orderStatus !== 'AWAITING_SHIPMENT' || order.fulfillmentHold
  tracking.hidden = !order.allowedTrackingStatuses.length
  byId('history').hidden = !shipment
  const previousStatus = trackingStatus.value
  trackingStatus.replaceChildren(
    ...order.allowedTrackingStatuses.map((status) => new Option(label(status), status)),
  )
  if (order.allowedTrackingStatuses.includes(previousStatus)) trackingStatus.value = previousStatus
  renderTimeline(timeline)
}

function orderPath(orderNo) {
  return '/logistics/orders/' + orderNo
}

async function findOrder(orderNo) {
  renderOrder(null)
  tracking.reset()
  if (!/^[0-9]{1,19}$/.test(orderNo) || BigInt(orderNo) < 1n || BigInt(orderNo) > 9223372036854775807n) {
    throw new Error('请输入有效的数字订单号。')
  }
  orderNoInput.value = orderNo
  const order = await request(orderPath(orderNo))
  orderNoInput.value = order.orderNo
  renderOrder(order)
  byId('detail-title').focus()
}

async function start() {
  let current
  try {
    current = await session()
  } catch (error) {
    retrySession.hidden = false
    throw error
  }
  if (isOperator(current)) await loadQueue()
  else if (current.user) announce('当前会话为其他角色，请使用物流账号登录。')
}

login.addEventListener('submit', (event) => {
  event.preventDefault()
  const body = new URLSearchParams(new FormData(login))
  run(async () => {
    await write('/login', body, { requireOperator: false, idempotent: false })
    login.reset()
    await start()
  })
})
logout.addEventListener('click', () => run(async () => {
  await write('/session/logout', undefined, { requireOperator: false, idempotent: false })
  await start()
}))
retrySession.addEventListener('click', () => run(start))

lookup.addEventListener('submit', (event) => {
  event.preventDefault()
  run(() => findOrder(orderNoInput.value.trim().replace(/^#\s*/, '')))
})
byId('refresh-list').addEventListener('click', () => run(loadQueue))
byId('refresh-order').addEventListener('click', () => run(async () => {
  renderOrder(await request(orderPath(selected.orderNo)))
}))
byId('ship').addEventListener('click', () => {
  confirmShipping.hidden = false
  byId('ship').hidden = true
  byId('confirm-ship').focus()
})
byId('cancel-ship').addEventListener('click', () => {
  confirmShipping.hidden = true
  byId('ship').hidden = false
  byId('ship').focus()
})
byId('confirm-ship').addEventListener('click', () => run(async () => {
  const orderNo = selected.orderNo
  renderOrder(await write(orderPath(orderNo) + '/shipments'))
  try {
    await loadQueue()
    announce('订单号 ' + orderNo + ' 已发货。')
  } catch (error) {
    announce('发货已完成，列表刷新失败。' + error.message, true)
  }
}))
tracking.addEventListener('submit', (event) => {
  event.preventDefault()
  const status = trackingStatus.value
  const location = trackingLocation.value.trim()
  if (!location) {
    announce('请填写物流节点地点。', true)
    trackingLocation.focus()
    return
  }
  run(async () => {
    const orderNo = selected.orderNo
    const path = orderPath(orderNo)
    await write(path + '/tracking', JSON.stringify({ status, location }))
    trackingLocation.value = ''
    try {
      renderOrder(await request(path))
      await loadQueue()
      announce('已保存订单号 ' + orderNo + ' 的物流节点。')
    } catch (error) {
      announce('节点已保存，状态刷新失败。' + error.message, true)
    }
  })
})

run(start)
