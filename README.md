# TradeTrail 商迹

TradeTrail 是一个小型电商订单系统。顾客浏览商品、结算和付款，商家上架商品、发货和查询物流，物流操作员按订单发货并登记轨迹。三个前端独立提供页面，共用一个 Spring Boot API 和 MySQL 数据库。

## 本地运行

需要 JDK 21、Maven 3.9、Node.js 22.12+ 和 Docker Compose。打开 Docker 后，在仓库根目录初始化数据库和前端依赖。

```powershell
docker compose up -d --wait mysql
npm ci --prefix frontend
npm ci --prefix frontend/customer
npm ci --prefix frontend/merchant
```

首次启动空的 MySQL 数据卷时，Compose 会建表并导入基础数据和[三端演示数据](database/03-demo-scenarios.sql)。新库包含 16 件商品（13 件已上架）、8 笔顾客订单、7 个运单和 1 笔待审核售后。已有数据卷可按[部署手册](docs/07-部署与运维手册.md#补充演示数据)追加同一批演示数据。后端启动后会用 Flyway 接管或校验迁移记录。

从仓库根目录打开两个终端，分别启动后端和前端。

| 终端 | 命令 | 默认端口 |
| --- | --- | --- |
| 后端 | `mvn spring-boot:run` | 8080 |
| 三端前端 | `npm --prefix frontend run dev` | 5173、5174、5175 |

Windows 上安装依赖后，也可以用一键脚本按默认端口启动。脚本从 `PATH` 查找 Maven、npm 和 Docker，日志写入 `target/local-run`。自定义端口时使用上面的分开启动命令。

```powershell
scripts\start-local.bat
```

对应的停止脚本关闭一键启动脚本登记的后端和前端。MySQL 会继续运行。

```powershell
scripts\stop-local.bat
```

| 入口 | 地址 | 本机演示账号 |
| --- | --- | --- |
| 顾客商城 | http://localhost:5173/ | `customer` / `customer123` |
| 商家管理台 | http://localhost:5174/ | `merchant` / `merchant123` |
| 物流工作台 | http://localhost:5175/ | `logistics` / `logistics123` |

可以在同一个浏览器的三个标签页分别登录。新库可直接选一件演示商品结算。商家也可以创建并上架自己的测试商品。

- 商家在「商品与库存」可保存草稿或创建时直接上架，在「订单履约」可按订单号或物流运单号查找订单并查看物流。
- 物流工作台可从近期履约订单中选择订单，也可输入顾客或商家看到的订单号。待发货且未冻结的订单可执行发货，之后可更新物流节点。发货生成模拟承运商运单，妥投后由顾客单独确认收货。

默认后端连接 Compose 的 `localhost:3311`。本机按默认端口启动无需改配置。更改端口、数据库或开放可信局域网访问时，可首次复制下列模板。已有私有副本可直接编辑，两个私有副本均已被 Git 忽略。

```powershell
Copy-Item config/application-local.example.yml config/application-local.yml
Copy-Item frontend/.env.example frontend/.env.local
```

完整配置、排错步骤和演示前检查见[部署与运维手册](docs/07-部署与运维手册.md)。

## 验证

启动 MySQL 和应用后，在另一个终端运行浏览器测试。测试会创建商品和订单，请使用测试用的项目实例。

```powershell
npm --prefix frontend exec -- playwright install chromium
npm --prefix frontend run test:e2e
```

Playwright 默认使用上述前后端端口，并在同一浏览器配置中验证三端会话。上架至少一件测试商品后，可执行 `node scripts/load-test.mjs` 验证商品查询。

## 文档

- [产品需求文档](docs/TradeTrail产品需求文档.md)
- [架构设计](docs/01-架构设计.md)
- [数据库表设计](docs/02-数据库表设计.md)
- [业务逻辑设计](docs/03-业务逻辑设计.md)
- [功能与接口设计](docs/04-功能与接口设计.md)
- [界面与交互设计](docs/05-界面与交互设计.md)
- [测试方案](docs/06-测试方案.md)
- [部署与运维手册](docs/07-部署与运维手册.md)
