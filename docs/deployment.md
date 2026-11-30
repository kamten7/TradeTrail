# 第五阶段 部署与演示

## 环境和第三方组件

| 项目 | 配置 |
| --- | --- |
| 应用 | JDK 21、Maven 3.9、Spring Boot 3.5.16，一个可执行 JAR |
| 数据库 | Docker Compose 中的 MySQL 8.4，主机端口 3311，课程库 `tradetrail_course` |
| 页面构建 | Node.js 22.12+，Vue 3、Vite，顾客端用 Vant，商家端用 Element Plus |
| 数据访问 | MyBatis-Plus 模板与注解 SQL，Flyway 管理结构 |
| 验证 | JUnit、MockMvc、Testcontainers 和 Playwright |

复用范围为 Web 框架、数据库访问和迁移、组件库及测试工具。交易状态、库存规则、角色权限和页面业务处理见本仓库实现。依赖名称与版本见 [Maven 配置](../pom.xml) 和两个 Web 工程的锁文件。

## 启动与核验

从仓库根目录按 [README](../README.md) 启动 Compose、构建页面、打包并启动 JAR。首次连接时，Flyway 在课程库中创建表。Compose 项目名为 `tradetrail-course`，使用自己的命名数据卷。

启动后先访问 `http://127.0.0.1:8080/session`。正常情况下会返回当前会话和 CSRF 字段，再分别打开顾客、商家、物流入口。若本机 8080 已被占用，可给 JAR 加上 `--server.port=18081`，并用对应端口访问。

如使用本机演示，建议附加 `--server.address=127.0.0.1`。演示账号与运行时配置见 [README](../README.md)。

演示口令供本机验证。可通过 `TRADETRAIL_CUSTOMER_HASH`、`TRADETRAIL_MERCHANT_HASH`、`TRADETRAIL_LOGISTICS_HASH` 覆盖 BCrypt 哈希。数据库账号、口令和 JDBC URL 可分别通过 `TRADETRAIL_DB_USER`、`TRADETRAIL_DB_PASSWORD` 和 `TRADETRAIL_DB_URL` 覆盖。演示连接默认使用 Docker MySQL 提供的 TLS。

```powershell
docker compose ps
docker compose logs --tail 50 mysql
docker compose stop mysql
```

`stop` 只停止容器，数据卷随 Compose 保留。运行问题先查应用终端日志和 MySQL 容器健康状态。当前课程版使用独立数据库初始化，完整版历史数据不会导入课程库。

## 五分钟演示顺序

| 时间 | 操作 | 画面证据 |
| --- | --- | --- |
| 0:00–0:40 | 展示一个应用、一个 MySQL 容器和三个登录入口 | Compose 健康状态、顾客/商家/物流页面 |
| 0:40–1:30 | 商家新建并上架商品，顾客加购下单 | 待付款订单、收货信息、库存变化 |
| 1:30–2:25 | 顾客模拟付款，商家发货 | 待发货变为已发货，复制运单号 |
| 2:25–3:25 | 物流操作员登记妥投，顾客查看轨迹并确认收货 | 地点、时间线和已完成状态 |
| 3:25–4:35 | 顾客发起售后，商家审批通过 | 售后退款完成，主订单保持已完成 |
| 4:35–5:00 | 展示测试汇总或运行记录 | 需求编号、三端验收与并发查询结果 |

录制时使用演示商品与地址，切换到三个独立浏览器会话。视频边操作边说明，输出 MP4，分辨率至少 720p。
