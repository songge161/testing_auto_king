import "dotenv/config";
import { chromium } from "playwright";
import { loadAuthConfig } from "../auth/config.js";
import { hasStoredSession, verifyAuthenticatedPage } from "../auth/session.js";

const config = loadAuthConfig();

try {
  if (!(await hasStoredSession(config.storageStatePath))) {
    throw new Error(`未找到登录态文件：${config.storageStatePath}。请先运行 npm run auth:login。`);
  }

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ storageState: config.storageStatePath, viewport: { width: 1440, height: 960 }, locale: "zh-CN", timezoneId: "Asia/Shanghai" });
  const page = await context.newPage();
  try {
    await verifyAuthenticatedPage(page, config);
    console.log("登录态有效。");
  } finally {
    await context.close();
    await browser.close();
  }
} catch (error) {
  console.error(`登录态无效：${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
