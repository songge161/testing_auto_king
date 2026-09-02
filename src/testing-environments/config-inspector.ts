import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import type { AuthConfig } from "../auth/config.js";
import { hasStoredSession, verifyAuthenticatedPage } from "../auth/session.js";
import type { TestEnvironment } from "../routing/environment-catalog.js";

export type ConfigInspection = {
  environmentId: string;
  environmentName: string;
  configUrl: string;
  pageTitle: string;
  visibleText: string;
  diagnostics: {
    shellOnly: boolean;
    consoleErrors: string[];
    failedRequests: Array<{ path: string; reason?: string }>;
    httpErrors: Array<{ status: number; path: string }>;
  };
  evidenceDir: string;
};

function normalizeLines(value: string): string {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).join("\n");
}

export async function inspectEnvironmentConfig(environment: TestEnvironment, auth: AuthConfig): Promise<ConfigInspection> {
  const configOrigin = new URL(environment.configUrl).origin;
  const spaceOrigin = new URL(environment.testEntryUrl).origin;
  if (configOrigin !== spaceOrigin) throw new Error("配置入口必须属于该测试环境空间，拒绝跨空间读取。");
  if (!(await hasStoredSession(auth.storageStatePath))) throw new Error("该环境尚未建立登录态，请先在管理页扫码登录。");

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const evidenceDir = resolve("artifacts", "environment-config", environment.id, timestamp);
  await mkdir(evidenceDir, { recursive: true, mode: 0o700 });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ storageState: auth.storageStatePath, viewport: { width: 1440, height: 960 }, locale: "zh-CN", timezoneId: "Asia/Shanghai" });
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  const failedRequests: Array<{ path: string; reason?: string }> = [];
  const httpErrors: Array<{ status: number; path: string }> = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("requestfailed", (request) => {
    failedRequests.push({ path: new URL(request.url()).pathname, reason: request.failure()?.errorText });
  });
  page.on("response", (response) => {
    if (response.status() >= 400) httpErrors.push({ status: response.status(), path: new URL(response.url()).pathname });
  });
  try {
    await verifyAuthenticatedPage(page, auth);
    await page.goto(environment.configUrl, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1_000);
    const visibleText = normalizeLines(await page.locator("body").innerText());
    const result: ConfigInspection = {
      environmentId: environment.id,
      environmentName: environment.name,
      configUrl: page.url(),
      pageTitle: await page.title(),
      visibleText,
      diagnostics: {
        // The app shell itself has only the workspace title/watermark. A low
        // text count with no list content must be reported as a render issue.
        shellOnly: visibleText.length < 40,
        consoleErrors: consoleErrors.slice(0, 20),
        failedRequests: failedRequests.slice(0, 20),
        httpErrors: httpErrors.slice(0, 20),
      },
      evidenceDir,
    };
    const screenshotPath = join(evidenceDir, "config-page.png");
    const detailPath = join(evidenceDir, "config-detail.private.json");
    await page.screenshot({ path: screenshotPath, fullPage: true });
    await writeFile(detailPath, `${JSON.stringify({ ...result, capturedAt: new Date().toISOString() }, null, 2)}\n`, "utf8");
    await chmod(screenshotPath, 0o600);
    await chmod(detailPath, 0o600);
    return result;
  } finally {
    await context.tracing.stop({ path: join(evidenceDir, "trace.zip") });
    await context.close();
    await browser.close();
  }
}
