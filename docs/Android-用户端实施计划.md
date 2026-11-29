# TradeTrail 用户端 Web 与 Android 实施计划

> 用户 Web 和 Capacitor 工程已实现。页面、按钮和动效需求见[用户端 PRD](PRD-用户端安卓App与三端Web体验升级.md)，运行步骤见[本地调试](Android-本地调试.md)。

## 1. 已确认的目标与边界

| 事项 | 决定 |
|---|---|
| Android 技术 | 在现有 `frontend/customer` Vue 3 项目中接入 Capacitor，生成 Android Studio 可打开的原生工程。App 的业务页面由 WebView 渲染。 |
| 首期用途 | 本机 Android 模拟器调试，产出可安装的调试 APK；不做应用商店发布。 |
| 用户业务 | 沿用当前商品、购物车、结算、模拟支付、订单、物流、确认收货、售后和演示账号。 |
| 视觉 | 用户 Web 与 Android App 采用 PRD 中的方案 C「街角好物」，保持同一设计系统，按屏宽分别排版。 |
| 保留范围 | 用户 Web 原 URL、路由和业务动作保留；店家 Web、物流 Web 页面不改版，只在闭环中回归使用。 |
| 后端 | 继续使用现有商城服务、数据库和物流模拟服务。只有模拟器登录或跨源通信验证证明必要时，才做最小后端入口调整。 |
| 本期之外 | 正式账号、真实支付、商品图片上传、推送、定位、扫码、应用商店发布、iOS。 |

## 2. 运行架构与数据流

```mermaid
flowchart LR
    WEB[用户浏览器<br/>Vue 页面] -->|同源 /api| PROXY[Web 开发代理或部署反向代理]
    PROXY --> API[商城 Spring Boot API]
    APP[Android 模拟器<br/>Capacitor + 内置 Vue 资源] -->|直连本机可达的 API 地址| API
    ADMIN[店家 Web] --> API
    LOGI[物流模拟服务] -->|签名 HTTP 通知| API
    API --> DB[(商城数据库)]
```

- **页面资源**：Web 由浏览器加载网站；Android App 将 Vite 构建产物随安装包带入 WebView。`npx cap sync android` 负责把产物复制到原生工程。[Capacitor 现有项目接入说明](https://capacitorjs.com/docs/getting-started)
- **业务请求**：两端共用商品、订单等 HTTP 合同，后端仍决定身份、价格、库存和状态。Android 不访问 MySQL，不复制交易规则。
- **地址差异**：Web 继续使用 `/api`。Android 使用 Capacitor 原生 HTTP 访问 `10.0.2.2:8080`，并由原生网络栈处理 Cookie。两端继续走后端的会话与 CSRF 校验。[Android 模拟器网络说明](https://developer.android.com/studio/run/emulator-networking-address)
- **环境隔离**：本机 HTTP 地址与明文许可只进入 Android 调试配置；不在发布配置中固定本机地址，不用 Capacitor `server.url` 将远端网站作为正式 App 页面。

## 3. 目标目录与职责

```text
frontend/
├─ shared/
│  ├─ models.ts                   两套 Vue 端共用的业务类型
│  └─ http.ts                     现有共用请求逻辑；改动须回归店家端
├─ customer/
│  ├─ src/
│  │  ├─ pages/                   用户 Web 与 Android 共用的业务页面
│  │  ├─ stores/                  用户会话和购物车状态
│  │  ├─ components/              方案 C 的用户端可复用组件，按实际需要创建
│  │  ├─ theme/                   方案 C 的设计变量和页面样式，按实际需要创建
│  │  └─ platform/                仅放 Web/Android 确实不同的入口适配
│  │     ├─ android-http.ts        Android 请求地址和原生 HTTP 适配
│  │     ├─ lifecycle.ts           App 前后台与刷新时机
│  │     ├─ navigation.ts          Android 系统返回键
│  │     ├─ request-key-store.ts   Android 原生落盘请求号
│  │     └─ checkout-recovery.ts   未确认下单的查询与恢复
│  ├─ capacitor.config.ts         App 标识、webDir 与原生配置
│  ├─ android/                    Capacitor 生成的 Android Gradle 工程
│  ├─ dist/                       Web 构建产物
│  └─ dist-android/               Android 调试构建产物
└─ merchant/                       保持现有店家 Web 项目
```

上图是**目标责任划分**，不是要求一次性创建全部空目录。`platform/` 不承载商品、订单或支付规则；当前共用请求层的修改必须保持店家 Web 行为。Android Gradle 工程不放进 Maven 模块，店家与物流页面不引入方案 C 样式。

## 4. 分批实施与完成门槛

每批完成后先验证，再进入下一批；批次是工作拆分，不代表本文已执行。

| 批次 | 实施内容 | 可检查的交付与门槛 |
|---|---|---|
| 0. 本机环境与最小工程 | 核对 Node、Android Studio、SDK、模拟器镜像与 Gradle 兼容性；在 `frontend/customer` 安装相容的 Capacitor 核心、CLI、Android 包，配置 `webDir=dist` 并生成 `android/`。固定同一 Capacitor 主版本。 | 原 Web `npm run build` 通过；Android Studio 能打开工程，空壳 App 能在本机模拟器启动。尚不声称登录可用。 |
| 1. 网络与登录技术验证 | 让 App 请求本机商城 `/products`、`/session`、`/login`；验证 Cookie、CSRF、CORS、退出、会话过期、重启 App 后恢复。明确调试环境的 API 地址与 HTTP 许可边界。 | 模拟器可登录演示客户账号并完成一笔受 CSRF 保护的写请求；未修改店家登录行为，未关闭服务端鉴权或全局 CSRF。若未通过，先解决认证合同再进入 UI 改造。 |
| 2. 幂等与生命周期 | 对未确认写请求持久保存原请求号并按账号隔离；处理前后台切换、恢复刷新、订单轮询暂停；系统返回键先关闭弹层再返回路由。 | 网络超时、重复点击、强制结束后恢复均不重复创建订单；后台不持续轮询；系统返回路径可预期。 |
| 3. 方案 C 用户界面 | 基于现有页面落实颜色、排版、导航、商品卡、结算、订单时间线；补齐登录、购物车、售后、空态、错误态；统一动效时间和可访问性。 | 用户 Web 手机/桌面和 Android 模拟器均可用；业务按钮沿用原接口与状态守卫；没有虚构商品图片、价格或付款结果。 |
| 4. 本地闭环与交付 | 从商品浏览到售后查询跑完整流程；检查输入法、安全区、大字、弱网；构建调试 APK 并重新安装验证。回归店家发货/售后、物流节点推送。 | App 在本机模拟器可安装、启动、登录和完成现有演示交易；用户 Web 构建与浏览器验收通过；店家、物流 Web 仍可操作且页面没有改版。 |

### 4.1 关键技术决策门槛

当前 [共享请求层](../frontend/shared/http.ts) 把 API 固定为 `/api`，同时负责 Cookie、CSRF 和 `Idempotency-Key`；用户端、店家端都依赖它。实现时优先保持业务请求合同，增加可配置的用户端地址和少量平台适配，避免复制一套 HTTP 实现。

1. **先试现有 Cookie 会话**：在模拟器 WebView 中完整测 `/session → /login → 写请求 → 重启 → /session → /session/logout`。如果跨源 Cookie 或 CSRF 不稳定，先记录失败的请求与响应，再决定最小认证调整；不以关闭 CSRF 作为通关手段。
2. **写请求恢复以服务端事实为准**：用户看到超时不等于订单失败。原请求号跨 App 进程重启保持可用；恢复后先查询订单/支付状态，再决定是否沿同键重试。
3. **只在调试包允许本机 HTTP**：模拟器地址由调试环境提供，正式用途另需 HTTPS 部署方案；不能把调试包当作公开发布包。
4. **路由逐项验证**：现有用户端使用 Vue `createWebHistory()`；要测试 App 冷启动、返回、从后台恢复和页面刷新。如果本地资源路径不满足需求，再针对 Android 调整路由策略，不提前重写所有路由。

## 5. 本机准备与构建顺序

已在本机检测到 Node `v24.18.0`、npm `11.16.0`、Android Studio 安装路径 `D:\Android Studio`、SDK 平台和 `adb.exe`；`adb` 未加入当前终端的 `PATH`。这些只证明文件存在，**未证明 Capacitor/Gradle 已构建成功或模拟器已可运行**。实施第 0 批时应对照所选 Capacitor 版本的[官方环境要求](https://capacitorjs.com/docs/getting-started/environment-setup)完成实际构建验证。

预期开发循环：

```text
启动现有商城后端与所需数据库
  → 在 frontend/customer 修改 Vue 页面
  → npm run android:sync
  → Android Studio 打开 frontend/customer/android 并运行模拟器
  → 同时用浏览器验收用户 Web
```

店家 Web 与物流服务按现有[开发与部署说明](development-and-deployment.md)启动；它们用于发货、售后审核和轨迹推送，不是本期改版对象。每次生成 Android 安装包前必须先重新构建 Vue 并同步，否则 App 里可能仍是上一次的页面。

## 6. 验收清单与影响检查

- **两种用户入口**：同一个演示账号在浏览器和模拟器查看同一订单，金额、状态、物流和售后事实一致。
- **交易规则**：下单前服务端核价与库存；模拟付款显示等待确认；取消、收货、售后只在后端允许的状态进行。
- **故障恢复**：断网、15 秒超时、重复提交、App 后台与强制结束后恢复，不产生重复订单或支付尝试。
- **设备体验**：系统返回、弹层、输入法、安全区、大字体、触控目标和低动效偏好可用。
- **保留入口**：用户 Web 原业务可用；店家 Web 和物流 Web 的界面不改，仍能完成发货、审核、节点推送和重试。
- **工程检查**：用户端构建、Android 调试构建、相关前端/接口/浏览器测试通过；若认证入口发生变化，按 `agent.md` 补对应独立接口测试并检查店家端回归。

本计划不安排公开发布。若以后转向真实用户使用，需要单独制定正式身份、支付、部署、签名和数据治理方案，不沿用演示条件直接发布。

## 7. 本地验收记录

2026-11-29 使用本机 Android 模拟器和隔离 H2 服务完成验证。

- Android 调试 APK 成功安装。通过登录、加购、下单、模拟支付、查看物流、系统返回、确认收货、申请售后和退出。
- 模拟服务端已下单但 App 未收到响应，随后立即强制结束 App。重新打开购物车后找回同一笔订单，验证没有重复下单。
- 店家发货使用现有接口，物流节点经原 Web 页面提交并推送。浏览器回归 3 项通过，覆盖店家页面发货、收货、退货退款和失败重试。
- App 会话恢复测试启用了本地商城的持久 Cookie 配置。开发启动参数和 APK 路径见[本地调试](Android-本地调试.md)。
