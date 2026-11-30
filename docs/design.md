# 第二阶段 系统设计

## 逻辑与部署结构

顾客和商家页面使用 Vue。物流工作台是同一应用提供的表单页。两个 Vue 构建产物和物流静态资源一起进入 Spring Boot JAR。一个应用提供会话、HTTP 接口和数据库事务。

```mermaid
flowchart LR
    subgraph Browser[浏览器独立会话]
      C[顾客商城]
      M[商家管理台]
      L[物流工作台]
    end
    subgraph Application[单个 Spring Boot JAR]
      A[Controller 与会话权限]
      S[应用服务与订单状态机]
      P[MyBatis Mapper]
      A --> S --> P
    end
    C --> A
    M --> A
    L --> A
    P -->|JDBC| DB[(Docker MySQL)]
    DB --- Volume[(命名数据卷)]
```

| 页面 | 主要输入 | 结果与下一步 |
| --- | --- | --- |
| 顾客商城 `/customer/` | 商品查询、数量、地址、售后原因 | 商品列表 → 购物车 → 订单 → 付款、查看轨迹、收货和售后。 |
| 商家管理台 `/merchant/` | 商品信息、库存变更原因、发货确认、审核理由 | 商品与库存、订单履约、售后审核三个菜单。 |
| 物流工作台 `/logistics/` | 运单号、物流状态、地点 | 保存节点，顾客订单页展示运单的时间线。 |

课程版实测界面见[顾客订单](images/customer-orders-mobile.png)、[商家商品管理](images/merchant-products.png)和[物流节点录入](images/logistics-tracking.png)。

## 下单与库存

```mermaid
sequenceDiagram
    actor Customer as 顾客
    participant Cart as CartController
    participant Order as OrderService
    participant Stock as InventoryService
    participant DB as MySQL
    Customer->>Cart: 提交选中明细、期望价格和地址
    Cart->>Order: 结算并检查请求号
    Order->>DB: 按商品编号锁定并核对价格
    Order->>DB: 保存订单及成交快照
    Order->>Stock: 预留库存
    Stock->>DB: 条件更新并写库存流水
    alt 全部商品库存充足
        Order-->>Customer: 返回待付款订单
    else 商品已下架、变价或库存不足
        Order-->>Customer: 返回业务错误并回滚事务
    end
```

```mermaid
stateDiagram-v2
    [*] --> PENDING_PAYMENT: 结算并预留库存
    PENDING_PAYMENT --> AWAITING_SHIPMENT: 模拟付款
    PENDING_PAYMENT --> CLOSED_UNPAID: 取消或超时
    AWAITING_SHIPMENT --> SHIPPED: 商家发货
    SHIPPED --> COMPLETED: 顾客确认收货
    AWAITING_SHIPMENT --> CLOSED_REFUNDED: 售后退款并回补
    SHIPPED --> CLOSED_REFUNDED: 售后退款
    COMPLETED --> COMPLETED: 退款保留已完成
```

售后工单独立记录 `APPLIED → REJECTED` 或 `APPLIED → REFUNDED`。待审核期间冻结发货和收货，拒绝或退款完成时释放冻结。付款、关单、发货和售后先锁定同一订单行，变更状态时再次检查预期版本。已付款写入和预留确认在同一事务中完成。

## 关键类

```mermaid
classDiagram
    CartService --> OrderService
    OrderService --> InventoryService
    OrderService --> OrderState
    PaymentService --> OrderService
    FulfillmentService --> OrderService
    AfterSaleService --> OrderService
    AfterSaleService --> PaymentService
```

| 类 | 职责 |
| --- | --- |
| `OrderService` | 核价、订单快照、订单转换、状态审计。 |
| `OrderState` | 定义当前订单状态接受哪些事件。 |
| `InventoryService` | 预留、确认、释放和回补库存。 |
| `PaymentService` | 模拟支付、去重与整单退款记录。 |
| `FulfillmentService` | 发货、唯一运单与物流节点处理。 |
| `AfterSaleService` | 售后申请、履约冻结与审批。 |

## 数据库

```mermaid
erDiagram
    PRODUCT ||--|| STOCK : owns
    PRODUCT ||--o{ CART_ITEM : appears_in
    PRODUCT ||--o{ ORDER_ITEM : snapshotted_in
    SALES_ORDER ||--|{ ORDER_ITEM : contains
    SALES_ORDER ||--|{ INVENTORY_RESERVATION : reserves
    SALES_ORDER ||--o| PAYMENT_ATTEMPT : paid_by
    PAYMENT_ATTEMPT ||--o| REFUND_ATTEMPT : refunded_by
    SALES_ORDER ||--o| SHIPMENT : ships_as
    SHIPMENT ||--o{ TRACKING_EVENT : records
    SALES_ORDER ||--o| AFTER_SALE_CASE : reviewed_as
    AFTER_SALE_CASE ||--o{ AFTER_SALE_ACTION : audited_by
```

| 表 | 关键字段与约束 |
| --- | --- |
| `product`、`stock` | 商品编号、整数分价格、上下架标志。每商品一行库存，保存可售、预留、已售。 |
| `stock_adjustment`、`stock_ledger` | 调整原因、操作者和库存动作。库存流水按订单、商品、动作去重。 |
| `cart_item` | 顾客、商品、数量和选择标志。顾客与商品组合唯一。 |
| `sales_order`、`order_item` | 订单状态、版本、地址、金额、付款期限。明细保存名称、成交价和数量。 |
| `inventory_reservation`、`order_status_log` | 每单每商品的库存预留状态，以及订单状态转换、操作者和追踪编号。 |
| `payment_attempt`、`refund_attempt` | 一单一支付记录，一支付一退款记录。金额和结果独立保存。 |
| `shipment`、`tracking_event` | 每单一运单且运单号唯一。按运单号和时间查询节点。 |
| `after_sale_case`、`after_sale_action` | 每单一张工单，保存申请、审核原因、库存回补和动作日志。 |
| `idempotency_record` | 请求标识、请求指纹和成功响应，相同请求号不能改变载荷。 |

字段类型、索引和存储约束见 [Flyway 脚本](../src/main/resources/db/migration)。开发环境与复用组件见[部署文档](deployment.md)。
