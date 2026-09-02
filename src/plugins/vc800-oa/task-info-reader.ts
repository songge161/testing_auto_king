import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium, type Page } from "playwright";
import type { AuthConfig } from "../../auth/config.js";
import { hasStoredSession, verifyAuthenticatedPage } from "../../auth/session.js";

export type OaTestInfo = {
  taskUrl: string;
  pageTitle: string;
  /** All text currently rendered by the workflow detail page. Local only. */
  visibleFlowText: string;
  testInfo?: string;
  extractionMethod?: "associated-control" | "field-container" | "sibling-content" | "rendered-text";
  evidenceDir: string;
};

type ExtractedField = {
  testInfo: string;
  extractionMethod: NonNullable<OaTestInfo["extractionMethod"]>;
};

function normalize(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function preserveLines(value: string): string {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

async function waitForStableRenderedText(page: Page): Promise<string> {
  let previous = "";
  let stableSamples = 0;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const current = preserveLines(await page.locator("body").innerText());
    stableSamples = current && current === previous ? stableSamples + 1 : 0;
    if (stableSamples >= 2) return current;
    previous = current;
    await page.waitForTimeout(500);
  }
  return previous;
}

/**
 * The OA variants render the field value differently (input, form row, or
 * adjacent rich text). Keep extraction scoped to a literal field label so an
 * unrelated mention of an environment can never trigger test routing.
 */
async function extractNamedField(page: Page, label: string): Promise<ExtractedField | undefined> {
  const result = await page.evaluate(String.raw`(fieldLabel) => {
    const compact = (value) => (value ?? "").replace(/\s+/g, " ").trim();
    const visible = (element) => {
      const style = window.getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden";
    };
    const leaves = Array.from(document.querySelectorAll("label, dt, th, span, div"))
      .filter((element) => visible(element) && compact(element.innerText) === fieldLabel)
      .filter((element) => !Array.from(element.children).some((child) => compact(child.innerText) === fieldLabel));

    for (const labelElement of leaves) {
      const associatedId = labelElement.getAttribute("for");
      const associated = associatedId ? document.getElementById(associatedId) : null;
      if (associated && "value" in associated && compact(associated.value)) {
        return { testInfo: compact(associated.value), extractionMethod: "associated-control" };
      }

      const containers = [
        labelElement.closest(".el-form-item, .form-item, .field-item, tr, li"),
        labelElement.parentElement,
        labelElement.parentElement?.parentElement,
      ].filter((item) => Boolean(item));

      for (const container of containers) {
        const controls = Array.from(container.querySelectorAll("input, textarea"));
        const value = controls.map((control) => compact(control.value)).find(Boolean);
        if (value) return { testInfo: value, extractionMethod: "field-container" };

        const text = compact(container.innerText);
        const withoutLabel = compact(text.replace(fieldLabel, ""));
        if (withoutLabel && withoutLabel.length <= 4_000) {
          return { testInfo: withoutLabel, extractionMethod: "field-container" };
        }
      }

      const sibling = labelElement.nextElementSibling;
      const siblingText = compact(sibling?.innerText);
      if (siblingText) return { testInfo: siblingText, extractionMethod: "sibling-content" };
    }
    return undefined;
  }`, label) as unknown as ExtractedField | undefined;
  return result ? { testInfo: normalize(result.testInfo), extractionMethod: result.extractionMethod } : undefined;
}

/**
 * Some OA form renderers place labels and display values in separate Vue
 * subtrees, so they are adjacent in rendered text but not DOM siblings. This
 * fallback only accepts the first non-empty line directly after a normalized
 * field label; it never searches the whole page for environment names.
 */
function extractNamedFieldFromRenderedText(visibleText: string, label: string): ExtractedField | undefined {
  const normalizedLabel = label.replace(/[\s：:*]/g, "");
  const lines = visibleText.split("\n").map((line) => line.trim()).filter(Boolean);
  const candidates = lines.flatMap((line, index) => {
    if (line.replace(/[\s：:*]/g, "") !== normalizedLabel) return [];
    const value = lines[index + 1];
    return value && value.replace(/[\s：:*]/g, "") !== normalizedLabel ? [value] : [];
  });
  const value = candidates.at(-1);
  return value ? { testInfo: value, extractionMethod: "rendered-text" } : undefined;
}

export class OaTaskInfoReader {
  constructor(private readonly auth: AuthConfig) {}

  async read(taskUrl: string): Promise<OaTestInfo> {
    const target = new URL(taskUrl);
    const allowedOrigin = new URL(this.auth.loginUrl).origin;
    if (target.origin !== allowedOrigin) throw new Error(`拒绝访问非 OA 登录域名：${target.origin}`);
    if (!(await hasStoredSession(this.auth.storageStatePath))) {
      throw new Error("未找到 OA 登录态。请先运行 npm run auth:login。");
    }

    const capturedAt = new Date().toISOString().replace(/[:.]/g, "-");
    const evidenceDir = resolve("artifacts", "oa-task-route", capturedAt);
    await mkdir(evidenceDir, { recursive: true, mode: 0o700 });
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      storageState: this.auth.storageStatePath,
      viewport: { width: 1440, height: 960 },
      locale: "zh-CN",
      timezoneId: "Asia/Shanghai",
    });
    await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
    const page = await context.newPage();

    try {
      await verifyAuthenticatedPage(page, this.auth);
      await page.goto(taskUrl, { waitUntil: "domcontentloaded" });
      const visibleFlowText = await waitForStableRenderedText(page);
      const pageTitle = await page.title();
      const field = (await extractNamedField(page, "测试信息")) ?? extractNamedFieldFromRenderedText(visibleFlowText, "测试信息");

      const screenshotPath = join(evidenceDir, "task-page.png");
      const privateResultPath = join(evidenceDir, "flow-detail.private.json");
      await page.screenshot({ path: screenshotPath, fullPage: true });
      await writeFile(privateResultPath, `${JSON.stringify({
        capturedAt: new Date().toISOString(), taskUrl, pageTitle, visibleFlowText, ...field,
        note: "包含任务业务信息，仅限本机查看，不得提交、上传或转发。",
      }, null, 2)}\n`, "utf8");
      await chmod(screenshotPath, 0o600);
      await chmod(privateResultPath, 0o600);
      return { taskUrl, pageTitle, visibleFlowText, ...field, evidenceDir };
    } finally {
      await context.tracing.stop({ path: join(evidenceDir, "trace.zip") });
      await context.close();
      await browser.close();
    }
  }
}
