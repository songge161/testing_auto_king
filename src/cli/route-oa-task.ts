import "dotenv/config";
import { loadAuthConfig } from "../auth/config.js";
import { OaTaskInfoReader } from "../plugins/vc800-oa/task-info-reader.js";
import { EnvironmentCatalog } from "../routing/environment-catalog.js";

const taskUrl = process.argv[2];
if (!taskUrl) throw new Error("请提供 OA 任务详情 URL，例如：npm run task:route -- 'https://oa.example.com/?/flow/view/xxx'");

try {
  const task = await new OaTaskInfoReader(loadAuthConfig()).read(taskUrl);
  const route = task.testInfo ? await new EnvironmentCatalog().resolve(task.testInfo) : { status: "unmatched" as const };
  console.log(`OA 完整流程已只读提取（可见文本 ${task.visibleFlowText.length} 字）。`);
  console.log(task.testInfo ? `测试信息已提取（${task.testInfo.length} 字），字段方式：${task.extractionMethod}。` : "未发现“测试信息”字段，已阻止环境路由。");
  console.log(`路由结果：${route.status}${route.status === "matched" ? ` → ${route.environment.name}` : "（已阻止执行）"}`);
  console.log(`私有证据仅保存在：${task.evidenceDir}`);
} catch (error) {
  console.error(`OA 任务路由失败：${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
