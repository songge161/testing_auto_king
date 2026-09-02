import "dotenv/config";
import { CaseRepository } from "./application/case-repository.js";
import { RunService } from "./application/run-service.js";
import { CaseRunner } from "./execution/runner.js";
import { visionAdapterFromEnv } from "./execution/vision-factory.js";
import { createServer } from "./gateway/server.js";
import { EnvironmentCatalog } from "./routing/environment-catalog.js";

const baseUrl = process.env.APP_BASE_URL;
if (!baseUrl) throw new Error("缺少 APP_BASE_URL。请复制 .env.example 为 .env 后设置测试环境地址。");

const cases = new CaseRepository();
const runner = new CaseRunner({ baseUrl, storageStatePath: process.env.AUTH_STORAGE_STATE, visionAdapter: visionAdapterFromEnv() });
const runs = new RunService(cases, runner);
const environments = new EnvironmentCatalog();
const app = createServer(cases, runs, environments);

const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 3001);
await app.listen({ host, port });
