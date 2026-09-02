import { resolve } from "node:path";
import type { AuthConfig } from "../auth/config.js";
import type { TestEnvironment } from "../routing/environment-catalog.js";

/** The configuration page and execution page belong to the same test space. */
export function environmentSessionConfig(environment: TestEnvironment): AuthConfig {
  return {
    profile: "test-runner",
    loginUrl: environment.runnerLoginUrl ?? environment.testEntryUrl,
    probeUrl: environment.runnerProbeUrl ?? environment.testEntryUrl,
    successSelector: environment.runnerSuccessSelector,
    successUrlIncludes: environment.runnerSuccessUrlIncludes,
    storageStatePath: resolve(environment.runnerStorageStatePath),
    loginTimeoutMs: 180_000,
  };
}
