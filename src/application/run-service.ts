import type { RunResult } from "../execution/runner.js";
import { CaseRunner } from "../execution/runner.js";
import { CaseRepository } from "./case-repository.js";
import type { TestCase } from "../dsl/schema.js";

export type RunRecord = {
  id: string;
  caseId: string;
  status: "queued" | "running" | "passed" | "failed";
  createdAt: string;
  result?: RunResult;
  error?: string;
};

export class RunService {
  private readonly runs = new Map<string, RunRecord>();

  constructor(private readonly cases: CaseRepository, private readonly runner: CaseRunner) {}

  async create(caseId: string): Promise<RunRecord> {
    const testCase = await this.cases.get(caseId);
    if (!testCase) throw new Error(`未找到用例：${caseId}`);

    const id = crypto.randomUUID();
    const record: RunRecord = { id, caseId, status: "queued", createdAt: new Date().toISOString() };
    this.runs.set(id, record);

    void this.execute(record, testCase);
    return record;
  }

  get(id: string): RunRecord | undefined {
    return this.runs.get(id);
  }

  list(): RunRecord[] {
    return [...this.runs.values()].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  private async execute(record: RunRecord, testCase: TestCase): Promise<void> {
    record.status = "running";
    try {
      const result = await this.runner.run(testCase, record.id);
      record.result = result;
      record.status = result.status;
    } catch (error) {
      record.status = "failed";
      record.error = error instanceof Error ? error.message : String(error);
    }
  }
}
