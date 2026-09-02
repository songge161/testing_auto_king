import "dotenv/config";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { visionAdapterFromEnv } from "../execution/vision-factory.js";

const evidenceDir = resolve("artifacts", "vision-check", new Date().toISOString().replace(/[:.]/g, "-"));

try {
  await mkdir(evidenceDir, { recursive: true, mode: 0o700 });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 960, height: 540 }, locale: "zh-CN" });
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
  const page = await context.newPage();
  await page.setContent("<main style='padding: 64px; font: 32px sans-serif'><h1>视觉检查测试</h1><button>提交测试</button></main>");
  try {
    await visionAdapterFromEnv().execute({
      page,
      action: "expect_visible",
      target: { text: "视觉检查测试" },
      evidenceDir,
    });
    console.log(`视觉模型连通性验证通过；本地证据：${evidenceDir}`);
  } finally {
    await context.tracing.stop({ path: join(evidenceDir, "trace.zip") }).catch(() => undefined);
    await context.close();
    await browser.close();
  }
} catch (error) {
  console.error(`视觉模型连通性验证失败：${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
