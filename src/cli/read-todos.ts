import "dotenv/config";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { chromium } from "playwright";
import { loadAuthConfig } from "../auth/config.js";
import { hasStoredSession, verifyAuthenticatedPage } from "../auth/session.js";
import { readVisibleTodos } from "../plugins/vc800-oa/todo-reader.js";

const config = loadAuthConfig();
const capturedAt = new Date().toISOString().replace(/[:.]/g, "-");
const evidenceDir = resolve("artifacts", "todo-read", capturedAt);

function cell(value: string | undefined): string {
  return (value ?? "—").replace(/\|/g, "\\|");
}

function buildMarkdownReport(items: Awaited<ReturnType<typeof readVisibleTodos>>["items"]): string {
  const rows = items.map((item, index) => [
    String(index + 1),
    cell(item.status),
    cell(item.priority),
    cell(item.initiator),
    cell(item.title ?? item.summary),
    cell(item.occurredAt),
    item.parseConfidence === "structured" ? "完整" : "部分",
  ]);

  return [
    "# 我的待办（本地私有导出）",
    "",
    `- 抓取时间：${new Date().toISOString()}`,
    `- 当前已加载：${items.length} 条（未点击“加载更多”）`,
    "- 注意：本文件包含业务与个人信息，仅限本机查看，不得提交、上传或转发。",
    "",
    "| # | 状态 | 优先级 | 发起人 | 标题/摘要 | 时间 | 解析 |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map((row) => `| ${row.join(" | ")} |`),
    "",
  ].join("\n");
}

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
    await verifyAuthenticatedPage(page, config);
    const todos = await readVisibleTodos(page);
    await page.screenshot({ path: join(evidenceDir, "todo-list.png"), fullPage: true });
    const resultPath = join(evidenceDir, "todo-items.json");
    const reportPath = join(evidenceDir, "todo-report.md");
    await writeFile(resultPath, `${JSON.stringify({ capturedAt: new Date().toISOString(), ...todos }, null, 2)}\n`, "utf8");
    await writeFile(reportPath, buildMarkdownReport(todos.items), "utf8");
    await chmod(resultPath, 0o600);
    await chmod(reportPath, 0o600);

    const structuredCount = todos.items.filter((item) => item.parseConfidence === "structured").length;
    console.log(`只读待办提取完成：当前加载 ${todos.loadedCount} 条，其中 ${structuredCount} 条可按页面格式解析。`);
    console.log(`私有 JSON、Markdown 报告、截图和 trace 仅保存在：${evidenceDir}`);
  } finally {
    await context.tracing.stop({ path: join(evidenceDir, "trace.zip") });
    await context.close();
    await browser.close();
  }
} catch (error) {
  console.error(`待办读取失败：${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
