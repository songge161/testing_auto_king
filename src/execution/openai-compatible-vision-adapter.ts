import { chmod, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { Target } from "../dsl/schema.js";
import type { VisionAction, VisionAdapter } from "./vision-adapter.js";

const visionResponseSchema = z.object({
  found: z.boolean(),
  confidence: z.number().min(0).max(1),
  x: z.number().nonnegative().optional(),
  y: z.number().nonnegative().optional(),
  reason: z.string().optional(),
});

type VisionResponse = z.infer<typeof visionResponseSchema>;

export type OpenAiCompatibleVisionOptions = {
  baseUrl: string;
  apiKey: string;
  model: string;
  minConfidence?: number;
  timeoutMs?: number;
};

function describeTarget(target: Target): string {
  return Object.entries(target)
    .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
    .join(", ");
}

function extractText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === "object" && part !== null && "text" in part && typeof part.text === "string" ? part.text : ""))
      .join("\n");
  }
  throw new Error("视觉模型返回了无法识别的内容格式。");
}

function parseModelJson(content: string): VisionResponse {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? content;
  const json = fenced.slice(fenced.indexOf("{"), fenced.lastIndexOf("}") + 1);
  if (!json) throw new Error("视觉模型没有返回 JSON 对象。");
  return visionResponseSchema.parse(JSON.parse(json));
}

/**
 * Adapter for gateways that expose the OpenAI chat-completions vision format.
 * It intentionally receives only the current viewport and a minimal target
 * description. The model chooses a coordinate; Playwright still owns the action.
 */
export class OpenAiCompatibleVisionAdapter implements VisionAdapter {
  readonly name = "openai-compatible-vision";
  private readonly baseUrl: string;
  private readonly minConfidence: number;
  private readonly timeoutMs: number;

  constructor(private readonly options: OpenAiCompatibleVisionOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    this.minConfidence = options.minConfidence ?? 0.75;
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  async execute(input: Parameters<VisionAdapter["execute"]>[0]): Promise<void> {
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const screenshotPath = join(input.evidenceDir, `vision-${input.action}-${timestamp}.png`);
    const responsePath = join(input.evidenceDir, `vision-${input.action}-${timestamp}.json`);
    const image = await input.page.screenshot({ path: screenshotPath, fullPage: false });
    await chmod(screenshotPath, 0o600).catch(() => undefined);

    const decision = await this.decide({ action: input.action, target: input.target, image });
    await writeFile(responsePath, `${JSON.stringify({ adapter: this.name, action: input.action, target: input.target, decision }, null, 2)}\n`, "utf8");
    await chmod(responsePath, 0o600).catch(() => undefined);

    if (!decision.found || decision.confidence < this.minConfidence) {
      throw new Error(`视觉模型未能高置信度定位目标（found=${decision.found}，confidence=${decision.confidence}）：${decision.reason ?? "无说明"}`);
    }
    if (input.action === "expect_visible") return;
    if (decision.x === undefined || decision.y === undefined) {
      throw new Error("视觉模型确认找到目标，但未返回点击坐标。");
    }

    await input.page.mouse.click(decision.x, decision.y);
    if (input.action === "fill") {
      await input.page.keyboard.press("Control+A");
      await input.page.keyboard.insertText(input.value ?? "");
    }
  }

  private async decide(input: { action: VisionAction; target: Target; image: Buffer }): Promise<VisionResponse> {
    const prompt = [
      "你是受控 UI 测试的视觉定位器。只根据当前视口截图回答，不要臆测截图外的内容。",
      `目标动作：${input.action}。目标特征：${describeTarget(input.target)}。`,
      "返回严格 JSON，不要使用 Markdown：",
      '{"found":boolean,"confidence":0到1的小数,"x":点击坐标x或省略,"y":点击坐标y或省略,"reason":"简短原因"}',
      "x/y 必须是截图像素坐标；expect_visible 仅需判断 found，不需要坐标。",
    ].join("\n");

    const response = await fetch(`${this.baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.options.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.options.model,
        temperature: 0,
        max_tokens: 300,
        messages: [
          { role: "system", content: "你只输出符合用户提供 JSON Schema 的对象。" },
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: `data:image/png;base64,${input.image.toString("base64")}` } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    const body = await response.text();
    if (!response.ok) throw new Error(`视觉模型调用失败（HTTP ${response.status}）：${body.slice(0, 500)}`);
    const payload: unknown = JSON.parse(body);
    const content = payload && typeof payload === "object" && "choices" in payload && Array.isArray(payload.choices) ? payload.choices[0]?.message?.content : undefined;
    return parseModelJson(extractText(content));
  }
}
