import { resolve } from "node:path";
import { CaseRepository } from "../application/case-repository.js";

const directory = process.argv[2] ?? "cases";
const repository = new CaseRepository(resolve(directory));

try {
  const cases = await repository.list();
  console.log(`DSL 校验通过：${cases.length} 个用例`);
  for (const testCase of cases) console.log(`- ${testCase.id} (${testCase.name})`);
} catch (error) {
  console.error("DSL 校验失败：", error);
  process.exitCode = 1;
}
