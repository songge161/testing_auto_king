import "dotenv/config";
import { chmod, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { chromium } from "playwright";
import { loadAuthConfig } from "../auth/config.js";
import { verifyAuthenticatedPage } from "../auth/session.js";

const config = loadAuthConfig();
const browser = await chromium.launch({ headless: false });
const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: "zh-CN", timezoneId: "Asia/Shanghai" });
const page = await context.newPage();

async function waitForManualConfirmation(timeoutMs: number): Promise<void> {
  const readline = createInterface({ input: stdin, output: stdout });
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      readline.question("确认已登录后按 Enter；输入 Ctrl+C 可取消："),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("等待扫码确认超时。")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    readline.close();
  }
}

try {
  await page.goto(config.loginUrl, { waitUntil: "domcontentloaded" });
  console.log("已打开登录页。请在这个浏览器窗口中完成扫码并确认进入目标页面。");
  await waitForManualConfirmation(config.loginTimeoutMs);

  await verifyAuthenticatedPage(page, config);
  await mkdir(dirname(config.storageStatePath), { recursive: true, mode: 0o700 });
  await context.storageState({ path: config.storageStatePath });
  await chmod(config.storageStatePath, 0o600);
  console.log(`登录态已保存到本机：${config.storageStatePath}`);
  console.log("请勿提交、上传或共享该文件。");
} catch (error) {
  console.error(`建立登录态失败：${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await context.close();
  await browser.close();
}
