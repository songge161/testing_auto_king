import { access } from "node:fs/promises";
import type { Page } from "playwright";
import type { AuthConfig } from "./config.js";

export async function hasStoredSession(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Verifies that a protected page is actually visible. A stable test id is more
 * reliable than URL matching for SPA applications that retain their route.
 */
export async function verifyAuthenticatedPage(page: Page, config: AuthConfig): Promise<void> {
  if (!config.successSelector && !config.successUrlIncludes) {
    throw new Error("请配置 AUTH_SUCCESS_SELECTOR（推荐）或 AUTH_SUCCESS_URL_INCLUDES，才能验证扫码后的登录态。");
  }

  await page.goto(config.probeUrl, { waitUntil: "domcontentloaded" });

  if (config.successSelector) {
    try {
      await page.locator(config.successSelector).waitFor({ state: "visible", timeout: 10_000 });
      return;
    } catch (error) {
      if (!config.successUrlIncludes) {
        throw new Error(`未找到登录成功标识 ${config.successSelector}。请确认已扫码，或更新 AUTH_SUCCESS_SELECTOR。`, { cause: error });
      }
    }
  }

  if (config.successUrlIncludes && page.url().includes(config.successUrlIncludes)) return;

  throw new Error(`当前页面未满足登录成功条件：${page.url()}`);
}
