import { resolve } from "node:path";

export type AuthConfig = {
  profile: AuthProfile;
  loginUrl: string;
  probeUrl: string;
  successSelector?: string;
  successUrlIncludes?: string;
  storageStatePath: string;
  loginTimeoutMs: number;
};

export type AuthProfile = "default" | "config-admin" | "test-runner";

const profilePrefixes: Record<AuthProfile, string | undefined> = {
  default: undefined,
  "config-admin": "CONFIG_AUTH_",
  "test-runner": "TEST_AUTH_",
};

function optional(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value || undefined;
}

function required(name: string): string {
  const value = optional(name);
  if (!value) throw new Error(`缺少 ${name}。请在 .env 中配置目标系统地址。`);
  return value;
}

function profileValue(profile: AuthProfile, suffix: string): string | undefined {
  const prefix = profilePrefixes[profile];
  return (prefix ? optional(`${prefix}${suffix}`) : undefined) ?? optional(`AUTH_${suffix}`);
}

export function parseAuthProfile(args = process.argv.slice(2)): AuthProfile {
  const profileIndex = args.indexOf("--profile");
  const rawProfile = profileIndex >= 0 ? args[profileIndex + 1] : undefined;
  if (!rawProfile) return "default";
  if (rawProfile === "config-admin" || rawProfile === "test-runner") return rawProfile;
  throw new Error("--profile 仅支持 config-admin 或 test-runner。");
}

export function loadAuthConfig(profile = parseAuthProfile()): AuthConfig {
  const loginUrl = profileValue(profile, "LOGIN_URL") ?? required("APP_BASE_URL");
  const timeoutSeconds = Number(profileValue(profile, "LOGIN_TIMEOUT_SECONDS") ?? "180");
  if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) {
    throw new Error("AUTH_LOGIN_TIMEOUT_SECONDS 必须是大于 0 的秒数。");
  }

  return {
    profile,
    loginUrl,
    probeUrl: profileValue(profile, "PROBE_URL") ?? loginUrl,
    successSelector: profileValue(profile, "SUCCESS_SELECTOR"),
    successUrlIncludes: profileValue(profile, "SUCCESS_URL_INCLUDES"),
    storageStatePath: resolve(profileValue(profile, "STORAGE_STATE") ?? "secrets/auth/storage-state.json"),
    loginTimeoutMs: timeoutSeconds * 1000,
  };
}
