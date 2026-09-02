import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import { interpolate } from "../dsl/loader.js";
import type { TestCase, TestStep } from "../dsl/schema.js";
import { StrategyRouter } from "./strategy-router.js";
import { DisabledVisionAdapter, type VisionAdapter } from "./vision-adapter.js";
import { hasStoredSession } from "../auth/session.js";

export type StepResult = {
  id: string;
  action: TestStep["action"];
  status: "passed" | "failed";
  durationMs: number;
  error?: string;
};

export type RunResult = {
  runId: string;
  caseId: string;
  status: "passed" | "failed";
  startedAt: string;
  finishedAt: string;
  evidenceDir: string;
  steps: StepResult[];
  error?: string;
};

export type RunnerOptions = {
  baseUrl: string;
  artifactsDir?: string;
  visionAdapter?: VisionAdapter;
  storageStatePath?: string;
};

export class CaseRunner {
  private readonly artifactsDir: string;
  private readonly router: StrategyRouter;

  constructor(private readonly options: RunnerOptions) {
    this.artifactsDir = options.artifactsDir ?? "artifacts";
    this.router = new StrategyRouter(options.visionAdapter ?? new DisabledVisionAdapter());
  }

  async run(testCase: TestCase, runId: string = crypto.randomUUID()): Promise<RunResult> {
    const startedAt = new Date().toISOString();
    const evidenceDir = join(this.artifactsDir, runId);
    const steps: StepResult[] = [];
    await mkdir(evidenceDir, { recursive: true });

    const browser = await chromium.launch({ headless: true });
    const storedSession = this.options.storageStatePath && (await hasStoredSession(this.options.storageStatePath)) ? this.options.storageStatePath : undefined;
    const context = await browser.newContext({
      storageState: storedSession,
      viewport: { width: 1440, height: 960 },
      locale: "zh-CN",
      timezoneId: "Asia/Shanghai",
    });
    await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
    const page = await context.newPage();

    try {
      for (const step of testCase.steps) {
        steps.push(await this.runStep(page, step, testCase.variables, evidenceDir));
      }
      const result = this.result(runId, testCase.id, "passed", startedAt, evidenceDir, steps);
      await this.writeEvidence(context, evidenceDir, result);
      return result;
    } catch (error) {
      await page.screenshot({ path: join(evidenceDir, "failure.png"), fullPage: true }).catch(() => undefined);
      const result = this.result(runId, testCase.id, "failed", startedAt, evidenceDir, steps, error);
      await this.writeEvidence(context, evidenceDir, result);
      return result;
    } finally {
      await context.close();
      await browser.close();
    }
  }

  private async runStep(page: Page, step: TestStep, variables: Record<string, string>, evidenceDir: string): Promise<StepResult> {
    const began = performance.now();
    try {
      switch (step.action) {
        case "navigate":
          await page.goto(new URL(interpolate(step.path, variables), this.options.baseUrl).toString(), { waitUntil: "networkidle" });
          break;
        case "click":
          await this.router.click(page, step.target, step.strategy ?? "semantic", evidenceDir);
          break;
        case "fill":
          await this.router.fill(page, step.target, interpolate(step.value, variables), step.strategy ?? "semantic", evidenceDir);
          break;
        case "expect_visible":
          await this.router.expectVisible(page, step.target, step.strategy ?? "semantic", evidenceDir);
          break;
        case "screenshot":
          await page.screenshot({ path: join(evidenceDir, `${step.name}.png`), fullPage: true });
          break;
      }
      return { id: step.id, action: step.action, status: "passed", durationMs: Math.round(performance.now() - began) };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const result = { id: step.id, action: step.action, status: "failed" as const, durationMs: Math.round(performance.now() - began), error: detail };
      await page.screenshot({ path: join(evidenceDir, `${step.id}-failed.png`), fullPage: true }).catch(() => undefined);
      throw Object.assign(new Error(`步骤 ${step.id} 失败：${detail}`), { stepResult: result });
    }
  }

  private result(
    runId: string,
    caseId: string,
    status: RunResult["status"],
    startedAt: string,
    evidenceDir: string,
    steps: StepResult[],
    error?: unknown,
  ): RunResult {
    const message = error instanceof Error ? error.message : error ? String(error) : undefined;
    const failedStep = error && typeof error === "object" && "stepResult" in error ? (error as { stepResult: StepResult }).stepResult : undefined;
    if (failedStep) steps.push(failedStep);
    return { runId, caseId, status, startedAt, finishedAt: new Date().toISOString(), evidenceDir, steps, error: message };
  }

  private async writeEvidence(context: BrowserContext, evidenceDir: string, result: RunResult): Promise<void> {
    await context.tracing.stop({ path: join(evidenceDir, "trace.zip") });
    await writeFile(join(evidenceDir, "result.json"), `${JSON.stringify(result, null, 2)}\n`, "utf8");
  }
}
