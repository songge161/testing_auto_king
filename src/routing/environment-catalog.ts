import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { z } from "zod";

const environmentSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, "环境 ID 只能包含小写字母、数字和连字符"),
  name: z.string().min(1),
  enabled: z.boolean().default(true),
  keywords: z.array(z.string().min(1)).min(1),
  configUrl: z.url(),
  testEntryUrl: z.url(),
  runnerLoginUrl: z.url().optional(),
  runnerProbeUrl: z.url().optional(),
  runnerSuccessSelector: z.string().min(1).optional(),
  runnerSuccessUrlIncludes: z.string().min(1).optional(),
  runnerStorageStatePath: z.string().min(1),
});

export const environmentCatalogSchema = z.object({
  sourceField: z.string().min(1).default("测试信息"),
  environments: z.array(environmentSchema).min(1),
}).superRefine((catalog, context) => {
  const ids = new Set<string>();
  for (const environment of catalog.environments) {
    if (ids.has(environment.id)) context.addIssue({ code: "custom", message: `环境 ID 重复：${environment.id}` });
    ids.add(environment.id);
  }
});

export type EnvironmentCatalogData = z.infer<typeof environmentCatalogSchema>;
export type TestEnvironment = EnvironmentCatalogData["environments"][number];

export type RoutingResult =
  | { status: "matched"; environment: TestEnvironment; matchedKeywords: string[] }
  | { status: "unmatched"; matchedKeywords: [] }
  | { status: "ambiguous"; candidates: Array<{ environment: TestEnvironment; matchedKeywords: string[] }> };

export class EnvironmentCatalog {
  constructor(private readonly filePath = resolve("config/environments.json")) {}

  async get(): Promise<EnvironmentCatalogData> {
    const raw = await readFile(this.filePath, "utf8");
    return environmentCatalogSchema.parse(JSON.parse(raw));
  }

  async save(input: unknown): Promise<EnvironmentCatalogData> {
    const catalog = environmentCatalogSchema.parse(input);
    await mkdir(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${crypto.randomUUID()}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(catalog, null, 2)}\n`, "utf8");
    await rename(temporaryPath, this.filePath);
    return catalog;
  }

  async resolve(testInfo: string): Promise<RoutingResult> {
    const normalized = testInfo.toLocaleLowerCase("zh-CN");
    const candidates = (await this.get()).environments
      .filter((environment) => environment.enabled)
      .map((environment) => ({
        environment,
        // Test information may name an environment ("dev5") or directly
        // provide its target URL. Treat the configured test-entry hostname as
        // an equally explicit signal, never infer a destination from other
        // workflow fields.
        matchedKeywords: [...new Set([
          ...environment.keywords,
          new URL(environment.testEntryUrl).hostname,
        ])].filter((signal) => normalized.includes(signal.toLocaleLowerCase("zh-CN"))),
      }))
      .filter((candidate) => candidate.matchedKeywords.length > 0);

    if (candidates.length === 0) return { status: "unmatched", matchedKeywords: [] };
    if (candidates.length > 1) return { status: "ambiguous", candidates };
    return { status: "matched", ...candidates[0] };
  }
}
