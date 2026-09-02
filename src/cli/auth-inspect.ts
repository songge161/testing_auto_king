import "dotenv/config";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { loadAuthConfig } from "../auth/config.js";
import { hasStoredSession, verifyAuthenticatedPage } from "../auth/session.js";

const config = loadAuthConfig();
const inspectedAt = new Date().toISOString().replace(/[:.]/g, "-");
const evidenceDir = resolve("artifacts", "auth-inspect", inspectedAt);

try {
  if (!(await hasStoredSession(config.storageStatePath))) {
    throw new Error(`未找到登录态文件：${config.storageStatePath}。请先运行 npm run auth:login。`);
  }

  await mkdir(evidenceDir, { recursive: true });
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
    await verifyAuthenticatedPage(page, config);
    await page.screenshot({ path: join(evidenceDir, "todo-page.png"), fullPage: true });

    // Only structural data is retained here. Task content extraction is added
    // later after the page semantics and the user's required fields are known.
    const summary = {
      inspectedAt: new Date().toISOString(),
      pageTitle: await page.title(),
      pageUrl: page.url(),
      headingCount: await page.getByRole("heading").count(),
      buttonCount: await page.getByRole("button").count(),
      linkCount: await page.getByRole("link").count(),
      screenshot: "todo-page.png",
      trace: "trace.zip",
    };
    await writeFile(join(evidenceDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`, "utf8");
    console.log(`只读页面勘察完成：${evidenceDir}`);
  } finally {
    await context.tracing.stop({ path: join(evidenceDir, "trace.zip") });
    await context.close();
    await browser.close();
  }
} catch (error) {
  console.error(`页面勘察失败：${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
