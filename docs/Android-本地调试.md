# 商迹 Android 本地调试

用户 Web 和 Android 共用 `frontend/customer/src` 的 Vue 页面。Web 执行 `npm run build`，产物写入 `dist/`。Android 执行 `npm run android:sync`，将 `dist-android/` 的资源复制到 Android 工程。修改 Vue 页面后先同步，再从 Android Studio 运行。

## 1. 启动商城

在 IDEA 使用已有的商城启动配置，默认端口为 `8080`。按所选 profile 启动 H2 或 MySQL。需要调试退出 App 后的会话恢复时，可以仅给本地商城启动配置加上程序参数 `--server.servlet.session.cookie.max-age=30m`。会话过期或商城重启后，App 会要求重新登录，尚未确认的下单请求号仍在本机保留。

用户 Web 可同时运行。店家发货和物流节点推送仍从原来两个 Web 入口操作。[开发与部署](development-and-deployment.md)

## 2. 在 Android Studio 运行

使用兼容 Capacitor 8 的 Android Studio、Node.js 22 或更新版本，以及 JDK 21。通过 Android Studio 的 SDK Manager 安装 **Android SDK Platform 36**。编译 SDK 与模拟器系统镜像是两项独立配置，本机已有的较新模拟器可继续使用。[Capacitor 环境要求](https://capacitorjs.com/docs/getting-started/environment-setup)

从仓库根目录打开 PowerShell，执行：

```powershell
Set-Location frontend/customer
npm ci
npm run android:sync
npm run android:open
```

在 Android Studio 选择本机模拟器，然后运行 `app`。也可以手动打开 `frontend/customer/android`。

如果 `android:open` 未定位到 Android Studio，在当前终端将 `CAPACITOR_ANDROID_STUDIO_PATH` 设置为本机的 Android Studio 可执行文件路径即可。

App 默认访问模拟器到开发机的地址 `http://10.0.2.2:8080`。如果 IDEA 中改了商城端口，先在当前 PowerShell 设置对应端口，再重新同步和构建。[Android 模拟器网络](https://developer.android.com/studio/run/emulator-networking-address)

```powershell
$env:VITE_ANDROID_API_BASE = 'http://10.0.2.2:18081'
npm run android:sync
```

## 3. 生成和安装调试 APK

可以使用 Android Studio 的 APK 构建功能，也可以在同步之后从 `frontend/customer` 执行下列命令。首次从终端编译时，先让 Android Studio 同步生成 SDK 路径配置，或把 `ANDROID_HOME` 指向已安装的 SDK。

```powershell
Set-Location android
.\gradlew.bat :app:assembleDebug
```

APK 位于 `frontend/customer/android/app/build/outputs/apk/debug/app-debug.apk`。可拖入已启动的模拟器安装，也可使用 `adb install -r`。终端找不到 `adb` 时，从 Android SDK 的 `platform-tools` 目录调用 `adb.exe`。

## 4. 请求与恢复

- App 从安装包加载页面，使用 Capacitor 原生 HTTP 访问商城，继续使用现有 Cookie、CSRF 和订单接口。Android 的 HTTP 明文许可限定在调试构建与 `10.0.2.2`。
- 商品照片通过商城 API 获取。使用有照片数据的 MySQL 开发库时，同时启动本地 MinIO。[商品图片与对象存储](商品图片与对象存储.md)
- 调试商城地址以同步时的构建为准。能打开 App 但商品加载失败时，先检查 IDEA 的商城端口，再确认已重新同步。
- Android 在发送交易写请求前，将请求号写入应用私有存储。订单提交结果未知时，重新打开购物车会先查询近期订单。找到原订单后可直接查看。若尚未查到，按原商品、数量与收货信息重试会沿用原请求号。恢复数据只保存请求号和摘要。
- 切至后台会暂停订单轮询。返回 App 后会刷新会话与订单。系统返回键优先关闭弹层或确认框。
