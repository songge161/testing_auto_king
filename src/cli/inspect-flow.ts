import "dotenv/config";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { loadAuthConfig } from "../auth/config.js";
import { hasStoredSession } from "../auth/session.js";

const targetUrl = process.argv[2];
if (!targetUrl) throw new Error("请提供流程 URL，例如：npm run flow:inspect -- 'https://example.com/?/flow/view/xxx'");

const config = loadAuthConfig();
const capturedAt = new Date().toISOString().replace(/[:.]/g, "-");
const evidenceDir = resolve("artifacts", "flow-inspect", capturedAt);

try {
  if (!(await hasStoredSession(config.storageStatePath))) {
    throw new Error(`未找到登录态文件：${config.storageStatePath}。请先运行 npm run auth:login。`);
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
    await page.goto(targetUrl, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1_000);
    await page.screenshot({ path: join(evidenceDir, "flow-page.png"), fullPage: true });
    await chmod(join(evidenceDir, "flow-page.png"), 0o600);

    const summary = {
      inspectedAt: new Date().toISOString(),
      pageTitle: await page.title(),
      pageUrl: page.url(),
      buttonCount: await page.getByRole("button").count(),
      linkCount: await page.getByRole("link").count(),
      inputCount: await page.locator("input, textarea, select").count(),
      screenshot: "flow-page.png",
      trace: "trace.zip",
    };
    const summaryPath = join(evidenceDir, "summary.json");
    await writeFile(summaryPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
    await chmod(summaryPath, 0o600);
    console.log(`流程只读勘察完成：${evidenceDir}`);
  } finally {
    await context.tracing.stop({ path: join(evidenceDir, "trace.zip") });
    await context.close();
    await browser.close();
  }
} catch (error) {
  console.error(`流程勘察失败：${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
