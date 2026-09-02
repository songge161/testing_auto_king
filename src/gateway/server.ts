import Fastify from "fastify";
import type { CaseRepository } from "../application/case-repository.js";
import type { RunService } from "../application/run-service.js";
import { EnvironmentCatalog } from "../routing/environment-catalog.js";
import { loadAuthConfig } from "../auth/config.js";
import { AuthSessionManager } from "../auth/session-manager.js";
import type { AuthProfile } from "../auth/config.js";
import type { TestEnvironment } from "../routing/environment-catalog.js";
import { environmentSessionConfig } from "../testing-environments/session-config.js";
import { inspectEnvironmentConfig } from "../testing-environments/config-inspector.js";
import { OaTaskInfoReader } from "../plugins/vc800-oa/task-info-reader.js";
import { dashboardHtml } from "./dashboard.js";

export function createServer(cases: CaseRepository, runs: RunService, environments: EnvironmentCatalog) {
  const app = Fastify({ logger: true });
  const authSessions = new AuthSessionManager();
  const profiles: AuthProfile[] = ["default"];

  function profileFrom(value: string): AuthProfile {
    if (profiles.includes(value as AuthProfile)) return value as AuthProfile;
    throw new Error("不支持的登录态类型。");
  }

  async function environmentFrom(id: string): Promise<TestEnvironment> {
    const environment = (await environments.get()).environments.find((item) => item.id === id);
    if (!environment) throw new Error("未找到测试环境。");
    return environment;
  }

  app.get("/", async (_request, reply) => reply.type("text/html; charset=utf-8").send(dashboardHtml));
  app.get("/health", async () => ({ status: "ok" }));

  app.get("/api/environments", async () => environments.get());

  app.get("/api/auth-sessions", async () => ({ sessions: await Promise.all(profiles.map((profile) => authSessions.status(profile))) }));

  app.get("/api/environment-sessions", async () => {
    const catalog = await environments.get();
    return { sessions: await Promise.all(catalog.environments.map(async (environment) => ({
      environmentId: environment.id,
      environmentName: environment.name,
      session: await authSessions.statusEnvironment(environment.id, environmentSessionConfig(environment)),
    }))) };
  });

  app.post<{ Params: { profile: string } }>("/api/auth-sessions/:profile/start", async (request, reply) => {
    try {
      return await authSessions.start(profileFrom(request.params.profile));
    } catch (error) {
      return reply.code(422).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.post<{ Params: { profile: string } }>("/api/auth-sessions/:profile/confirm", async (request, reply) => {
    try {
      return await authSessions.confirm(profileFrom(request.params.profile));
    } catch (error) {
      return reply.code(422).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.post<{ Params: { profile: string } }>("/api/auth-sessions/:profile/cancel", async (request, reply) => {
    try {
      return await authSessions.cancel(profileFrom(request.params.profile));
    } catch (error) {
      return reply.code(422).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.post<{ Params: { environmentId: string } }>("/api/environment-sessions/:environmentId/start", async (request, reply) => {
    try {
      const environment = await environmentFrom(request.params.environmentId);
      return await authSessions.startEnvironment(environment.id, environmentSessionConfig(environment));
    } catch (error) {
      return reply.code(422).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.post<{ Params: { environmentId: string } }>("/api/environment-sessions/:environmentId/confirm", async (request, reply) => {
    try {
      const environment = await environmentFrom(request.params.environmentId);
      return await authSessions.confirmEnvironment(environment.id, environmentSessionConfig(environment));
    } catch (error) {
      return reply.code(422).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.post<{ Params: { environmentId: string } }>("/api/environment-sessions/:environmentId/cancel", async (request, reply) => {
    try {
      const environment = await environmentFrom(request.params.environmentId);
      return await authSessions.cancelEnvironment(environment.id, environmentSessionConfig(environment));
    } catch (error) {
      return reply.code(422).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.post<{ Params: { environmentId: string } }>("/api/environments/:environmentId/inspect-config", async (request, reply) => {
    try {
      const environment = await environmentFrom(request.params.environmentId);
      return await inspectEnvironmentConfig(environment, environmentSessionConfig(environment));
    } catch (error) {
      return reply.code(422).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.put<{ Body: unknown }>("/api/environments", async (request, reply) => {
    try {
      return await environments.save(request.body);
    } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.post<{ Body: { testInfo?: string } }>("/api/environment-routing/preview", async (request, reply) => {
    if (!request.body?.testInfo?.trim()) return reply.code(400).send({ error: "测试信息不能为空。" });
    return environments.resolve(request.body.testInfo);
  });

  app.post<{ Body: { taskUrl?: string } }>("/api/oa-task-routing/preview", async (request, reply) => {
    if (!request.body?.taskUrl?.trim()) return reply.code(400).send({ error: "OA 任务详情 URL 不能为空。" });
    try {
      const task = await new OaTaskInfoReader(loadAuthConfig()).read(request.body.taskUrl);
      const route = task.testInfo ? await environments.resolve(task.testInfo) : { status: "unmatched" as const, matchedKeywords: [] as string[] };
      // The local dashboard is bound to 127.0.0.1, so the operator can review
      // the exact OA field before a run. Do not write this field to server logs.
      return { ...route, source: {
        taskUrl: task.taskUrl,
        pageTitle: task.pageTitle,
        visibleFlowText: task.visibleFlowText,
        testInfo: task.testInfo,
        extractionMethod: task.extractionMethod,
        evidenceDir: task.evidenceDir,
      } };
    } catch (error) {
      return reply.code(422).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.get("/api/cases", async () => ({ cases: await cases.list() }));

  app.post<{ Body: { caseId?: string } }>("/api/runs", async (request, reply) => {
    if (!request.body?.caseId) return reply.code(400).send({ error: "caseId 是必填项" });
    try {
      const run = await runs.create(request.body.caseId);
      return reply.code(202).send(run);
    } catch (error) {
      return reply.code(404).send({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  app.get("/api/runs", async () => ({ runs: runs.list() }));

  app.get<{ Params: { runId: string } }>("/api/runs/:runId", async (request, reply) => {
    const run = runs.get(request.params.runId);
    return run ? reply.send(run) : reply.code(404).send({ error: "未找到运行记录" });
  });

  return app;
}
