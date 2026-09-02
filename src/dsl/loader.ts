import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import YAML from "yaml";
import { testCaseSchema, type TestCase } from "./schema.js";

export async function loadTestCase(filePath: string): Promise<TestCase> {
  const source = await readFile(filePath, "utf8");
  const parsed: unknown = YAML.parse(source);
  return testCaseSchema.parse(parsed);
}

export async function findCaseFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return findCaseFiles(path);
      return entry.isFile() && /\.ya?ml$/i.test(entry.name) ? [path] : [];
    }),
  );
  return files.flat();
}

export function interpolate(value: string, variables: Record<string, string>): string {
  return value.replace(/\$\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g, (_, key: string) => variables[key] ?? `\${${key}}`);
}
