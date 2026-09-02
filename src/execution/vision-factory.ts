import { OpenAiCompatibleVisionAdapter } from "./openai-compatible-vision-adapter.js";
import { DisabledVisionAdapter, type VisionAdapter } from "./vision-adapter.js";

function optional(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value || undefined;
}

export function visionAdapterFromEnv(): VisionAdapter {
  const provider = optional("VLM_PROVIDER");
  if (!provider) return new DisabledVisionAdapter();

  const baseUrl = optional("VLM_BASE_URL");
  const apiKey = optional("VLM_API_KEY");
  const model = optional("VLM_MODEL");
  if (!baseUrl || !apiKey || !model) {
    throw new Error("VLM_PROVIDER 已配置，但缺少 VLM_BASE_URL、VLM_API_KEY 或 VLM_MODEL。");
  }
  if (!["pepm", "openai-compatible"].includes(provider)) {
    throw new Error(`暂不支持的 VLM_PROVIDER：${provider}。目前支持 pepm 或 openai-compatible。`);
  }

  const confidence = Number(optional("VLM_MIN_CONFIDENCE") ?? "0.75");
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new Error("VLM_MIN_CONFIDENCE 必须在 0 到 1 之间。");

  // PEP-M model discovery returns namespaced IDs. Accept the shorter display
  // name in local configuration, but always send the gateway's canonical ID.
  const resolvedModel = provider === "pepm" && !model.includes("/") ? `deepseek/${model}` : model;
  return new OpenAiCompatibleVisionAdapter({ baseUrl, apiKey, model: resolvedModel, minConfidence: confidence });
}
