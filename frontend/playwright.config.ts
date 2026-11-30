// 浏览器验收启动隔离 H2 服务与双前端，避免污染开发库。
import { defineConfig } from '@playwright/test'

export default defineConfig({
  webServer: process.env.COURSE_URL
    ? undefined
    : {
        command: 'java -jar ../target/tradetrail-0.1.0-SNAPSHOT.jar',
        url: 'http://127.0.0.1:18080/session',
        timeout: 60000,
        reuseExistingServer: false,
        env: {
          SERVER_PORT: '18080',
          SPRING_DATASOURCE_URL:
            'jdbc:h2:mem:browser-acceptance;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1',
          SPRING_DATASOURCE_USERNAME: 'sa',
          SPRING_DATASOURCE_PASSWORD: '',
        },
      },
  testDir: './tests',
  timeout: 90000,
  expect: { timeout: 15000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    actionTimeout: 15000,
    browserName: 'chromium',
    headless: true,
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE },
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  outputDir: 'test-results',
})
