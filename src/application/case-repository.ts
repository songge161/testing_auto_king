import { basename, resolve } from "node:path";
import { findCaseFiles, loadTestCase } from "../dsl/loader.js";
import type { TestCase } from "../dsl/schema.js";

export class CaseRepository {
  constructor(private readonly casesDirectory = "cases") {}

  async list(): Promise<Array<Pick<TestCase, "id" | "name" | "tags" | "environment">>> {
    const cases = await this.all();
    return cases.map(({ id, name, tags, environment }) => ({ id, name, tags, environment }));
  }

  async get(caseId: string): Promise<TestCase | undefined> {
    return (await this.all()).find((testCase) => testCase.id === caseId);
  }

  async all(): Promise<TestCase[]> {
    const files = await findCaseFiles(resolve(this.casesDirectory));
    const cases = await Promise.all(files.map(loadTestCase));
    const duplicate = cases.find((item, index) => cases.findIndex((other) => other.id === item.id) !== index);
    if (duplicate) throw new Error(`发现重复用例 ID：${duplicate.id}（请检查 ${basename(this.casesDirectory)}）`);
    return cases;
  }
}
