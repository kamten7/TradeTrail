# TradeTrail 商迹

TradeTrail 是一个小型电商订单系统。顾客浏览商品、结算和付款，商家上架商品、发货和查询物流，物流操作员按订单发货并登记轨迹。三个页面由同一个 Spring Boot 应用提供，业务数据保存在一个 MySQL 数据库中。

## 本地运行

需要 JDK 21、Maven 3.9、Node.js 22.12+ 和 Docker Compose。打开 Docker 后，从仓库根目录执行以下命令。默认配置与 Compose 对齐，首次运行无需创建 `.env`、修改配置文件或指定 Spring profile。

```powershell
docker compose up -d --wait mysql
npm ci --prefix frontend/customer
npm ci --prefix frontend/merchant
npm --prefix frontend/customer run build
npm --prefix frontend/merchant run build
mvn clean package
java -jar target/tradetrail-0.1.0-SNAPSHOT.jar
```

| 入口 | 地址 | 本机演示账号 |
| --- | --- | --- |
| 顾客商城 | http://localhost:8080/customer/ | `customer` / `customer123` |
| 商家管理台 | http://localhost:8080/merchant/ | `merchant` / `merchant123` |
| 物流工作台 | http://localhost:8080/logistics/ | `logistics` / `logistics123` |

使用三个独立浏览器配置文件登录三端，或者在切换角色前退出当前账号。先由商家创建并上架有库存的商品，再开始顾客端结算。

- 商家在「商品与库存」可保存草稿或创建时直接上架，在「订单履约」可按订单号或物流运单号查找订单并查看物流。
- 物流工作台可从近期履约订单中选择订单，也可输入顾客或商家看到的订单号。待发货且未冻结的订单可执行发货，之后可更新物流节点。发货生成模拟承运商运单，妥投后由顾客单独确认收货。

应用从 `localhost:3311` 连接 Docker MySQL。Compose 创建数据库和用户，Flyway 在应用首次启动时建表。应用和数据库端口仅在本机开放。表中的账号用于本机演示。

## 验证

启动 MySQL 和应用后，在另一个终端运行浏览器测试。测试会创建商品和订单，请使用测试用的项目实例。

```powershell
npm ci --prefix frontend
npm --prefix frontend exec -- playwright install chromium
npm --prefix frontend run test:e2e
```

Playwright 默认访问 `http://localhost:8080`。上架至少一件测试商品后，可执行 `node scripts/load-test.mjs` 验证商品查询。

## 文档

- [产品需求文档](docs/TradeTrail产品需求文档.md)
- [架构设计](docs/01-架构设计.md)
- [数据库表设计](docs/02-数据库表设计.md)
- [业务逻辑设计](docs/03-业务逻辑设计.md)
- [功能与接口设计](docs/04-功能与接口设计.md)
- [界面与交互设计](docs/05-界面与交互设计.md)
- [测试方案](docs/06-测试方案.md)
- [部署与运维手册](docs/07-部署与运维手册.md)
