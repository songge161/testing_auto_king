import "dotenv/config";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { loadAuthConfig, parseAuthProfile } from "../auth/config.js";
import { hasStoredSession, verifyAuthenticatedPage } from "../auth/session.js";

function targetUrlFromArgs(args: string[]): string | undefined {
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--profile") {
      index += 1;
      continue;
    }
    return args[index];
  }
  return undefined;
}

const args = process.argv.slice(2);
const targetUrl = targetUrlFromArgs(args);
if (!targetUrl) {
  throw new Error("请提供配置中心 URL，例如：npm run config:inspect -- 'https://example.com/index.html#/config/setting'");
}

const config = loadAuthConfig(parseAuthProfile(args));
const target = new URL(targetUrl);
const loginOrigin = new URL(config.loginUrl).origin;
if (target.origin !== loginOrigin) {
  throw new Error(`拒绝访问不同源地址：目标为 ${target.origin}，配置账号只允许 ${loginOrigin}。`);
}

const capturedAt = new Date().toISOString().replace(/[:.]/g, "-");
const evidenceDir = resolve("artifacts", "config-inspect", capturedAt);

try {
  if (!(await hasStoredSession(config.storageStatePath))) {
    throw new Error(`未找到配置账号登录态文件：${config.storageStatePath}。请先运行 npm run auth:login:config。`);
  }

  await mkdir(evidenceDir, { recursive: true, mode: 0o700 });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    storageState: config.storageStatePath,
    viewport: { width: 1440, height: 960 },
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
  });
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
  const page = await context.newPage();

  try {
    // Verify the saved session at the dedicated probe route before navigating
    // to the requested page; do not let the verification replace the target.
    await verifyAuthenticatedPage(page, config);
    await page.goto(targetUrl, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1_000);

    const screenshotPath = join(evidenceDir, "config-page.png");
    await page.screenshot({ path: screenshotPath, fullPage: true });
    await chmod(screenshotPath, 0o600);
    const summaryPath = join(evidenceDir, "summary.json");
    await writeFile(summaryPath, `${JSON.stringify({
      inspectedAt: new Date().toISOString(),
      pageTitle: await page.title(),
      pageUrl: page.url(),
      headingCount: await page.getByRole("heading").count(),
      buttonCount: await page.getByRole("button").count(),
      linkCount: await page.getByRole("link").count(),
      inputCount: await page.locator("input, textarea, select").count(),
      screenshot: "config-page.png",
      trace: "trace.zip",
    }, null, 2)}\n`, "utf8");
    await chmod(summaryPath, 0o600);
    console.log(`配置中心只读勘察完成：${evidenceDir}`);
  } finally {
    await context.tracing.stop({ path: join(evidenceDir, "trace.zip") });
    await context.close();
    await browser.close();
  }
} catch (error) {
  console.error(`配置中心勘察失败：${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
