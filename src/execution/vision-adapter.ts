import type { Page } from "playwright";
import type { Target } from "../dsl/schema.js";

export type VisionAction = "click" | "fill" | "expect_visible";

export interface VisionAdapter {
  readonly name: string;
  execute(input: {
    page: Page;
    action: VisionAction;
    target: Target;
    value?: string;
    evidenceDir: string;
  }): Promise<void>;
}

/**
 * Intentionally safe default. A concrete provider must be explicitly wired in
 * after model, data-retention, cost and permission policies are approved.
 */
export class DisabledVisionAdapter implements VisionAdapter {
  readonly name = "disabled";

  async execute(): Promise<void> {
    throw new Error("AI 视觉降级未配置：请接入经过审批的 VisionAdapter，或为该步骤提供稳定语义定位。");
  }
}
