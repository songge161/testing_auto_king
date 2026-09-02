import type { Locator, Page } from "playwright";
import type { Strategy, Target } from "../dsl/schema.js";
import type { VisionAction, VisionAdapter } from "./vision-adapter.js";

export class StrategyRouter {
  constructor(private readonly vision: VisionAdapter) {}

  async click(page: Page, target: Target, strategy: Strategy, evidenceDir: string): Promise<void> {
    await this.withFallback(page, "click", target, strategy, evidenceDir, (locator) => locator.click());
  }

  async fill(page: Page, target: Target, value: string, strategy: Strategy, evidenceDir: string): Promise<void> {
    await this.withFallback(page, "fill", target, strategy, evidenceDir, (locator) => locator.fill(value), value);
  }

  async expectVisible(page: Page, target: Target, strategy: Strategy, evidenceDir: string): Promise<void> {
    await this.withFallback(page, "expect_visible", target, strategy, evidenceDir, (locator) => locator.waitFor({ state: "visible" }));
  }

  private async withFallback(
    page: Page,
    action: VisionAction,
    target: Target,
    strategy: Strategy,
    evidenceDir: string,
    semanticAction: (locator: Locator) => Promise<void>,
    value?: string,
  ): Promise<void> {
    try {
      await semanticAction(this.locatorFor(page, target));
    } catch (semanticError) {
      if (strategy !== "semantic_then_vision") throw semanticError;
      await this.vision.execute({ page, action, target, value, evidenceDir });
    }
  }

  private locatorFor(page: Page, target: Target): Locator {
    if (target.testId) return page.getByTestId(target.testId);
    if (target.label) return page.getByLabel(target.label, { exact: true });
    if (target.role) return page.getByRole(target.role as never, { name: target.name, exact: true });
    if (target.text) return page.getByText(target.text, { exact: true });
    throw new Error("无效 target：未找到可用的语义定位字段");
  }
}
