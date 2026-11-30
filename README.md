# TradeTrail 商迹

TradeTrail 是一个小型电商订单系统。顾客浏览商品、结算和付款，商家管理商品与订单，物流操作员登记运单节点。三个页面由同一个 Spring Boot 应用提供，业务数据保存在一个 MySQL 数据库中。

## 本地运行

环境需要 JDK 21、Maven 3.9、Node.js 22.12+ 和 Docker Compose。以下命令从仓库根目录执行。

```powershell
docker compose up -d --wait mysql
npm ci --prefix frontend/customer
npm ci --prefix frontend/merchant
npm --prefix frontend/customer run build
npm --prefix frontend/merchant run build
mvn clean package
java -jar target/tradetrail-0.1.0-SNAPSHOT.jar --spring.profiles.active=mysql
```

| 入口 | 地址 | 本机演示账号 |
| --- | --- | --- |
| 顾客商城 | http://127.0.0.1:8080/customer/ | `customer` / `customer123` |
| 商家管理台 | http://127.0.0.1:8080/merchant/ | `merchant` / `merchant123` |
| 物流工作台 | http://127.0.0.1:8080/logistics/ | `logistics` / `logistics123` |

使用三个独立浏览器配置文件登录三端，或者在切换角色前退出当前账号。先由商家创建并上架有库存的商品，再开始顾客端结算。

## 验证

```powershell
mvn -Pmysql-it verify
npm ci --prefix frontend
npm --prefix frontend exec -- playwright install chromium
npm --prefix frontend run test:e2e
```

MySQL 集成测试通过 Testcontainers 启动临时数据库。Playwright 默认使用打包后的 JAR 和临时 H2 数据库。

## 课程文档

- [实施阶段与验收记录](docs/Plan.md)
- [选题、功能需求与用例](docs/requirements.md)
- [单体架构、订单状态与数据库](docs/design.md)
- [测试方案与需求覆盖](docs/testing.md)
- [部署说明与演示顺序](docs/deployment.md)
