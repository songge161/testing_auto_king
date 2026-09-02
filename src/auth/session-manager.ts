import { chmod, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { loadAuthConfig, type AuthConfig, type AuthProfile } from "./config.js";
import { hasStoredSession, verifyAuthenticatedPage } from "./session.js";

export type SessionStatus = {
  profile: string;
  state: "valid" | "missing_or_expired" | "awaiting_scan" | "unconfigured";
  storageStatePath: string;
  message: string;
};

type PendingLogin = { browser: Browser; context: BrowserContext; page: Page };

export class AuthSessionManager {
  private readonly pending = new Map<string, PendingLogin>();

  private async statusFor(key: string, config: AuthConfig): Promise<SessionStatus> {
    if (!config.successSelector && !config.successUrlIncludes) {
      return { profile: key, state: "unconfigured", storageStatePath: config.storageStatePath, message: "请配置登录成功选择器或成功 URL 判定。" };
    }
    if (this.pending.has(key)) {
      return { profile: key, state: "awaiting_scan", storageStatePath: config.storageStatePath, message: "浏览器已打开，等待扫码后确认保存。" };
    }
    if (!(await hasStoredSession(config.storageStatePath))) {
      return { profile: key, state: "missing_or_expired", storageStatePath: config.storageStatePath, message: "未找到本地登录态。" };
    }

    const browser = await chromium.launch({ headless: true });
    let context: BrowserContext | undefined;
    try {
      context = await browser.newContext({ storageState: config.storageStatePath, locale: "zh-CN", timezoneId: "Asia/Shanghai" });
      await verifyAuthenticatedPage(await context.newPage(), config);
      return { profile: key, state: "valid", storageStatePath: config.storageStatePath, message: "登录态有效。" };
    } catch {
      return { profile: key, state: "missing_or_expired", storageStatePath: config.storageStatePath, message: "登录态已失效、损坏或无法验证，请重新扫码。" };
    } finally {
      await context?.close();
      await browser.close();
    }
  }

  async status(profile: AuthProfile): Promise<SessionStatus> {
    const config = loadAuthConfig(profile);
    return this.statusFor(profile, config);
  }

  async start(profile: AuthProfile): Promise<SessionStatus> {
    return this.startFor(profile, loadAuthConfig(profile));
  }

  async statusEnvironment(id: string, config: AuthConfig): Promise<SessionStatus> {
    return this.statusFor(`environment:${id}`, config);
  }

  async startEnvironment(id: string, config: AuthConfig): Promise<SessionStatus> {
    return this.startFor(`environment:${id}`, config);
  }

  private async startFor(key: string, config: AuthConfig): Promise<SessionStatus> {
    const existing = this.pending.get(key);
    if (existing) return this.statusFor(key, config);
    if (!config.successSelector && !config.successUrlIncludes) {
      return { profile: key, state: "unconfigured", storageStatePath: config.storageStatePath, message: "请先配置登录成功选择器或成功 URL 判定。" };
    }
    const browser = await chromium.launch({ headless: false });
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: "zh-CN", timezoneId: "Asia/Shanghai" });
    const page = await context.newPage();
    try {
      await page.goto(config.loginUrl, { waitUntil: "domcontentloaded" });
      this.pending.set(key, { browser, context, page });
      return { profile: key, state: "awaiting_scan", storageStatePath: config.storageStatePath, message: "已打开浏览器。完成扫码并进入目标页面后，点击“确认保存”。" };
    } catch (error) {
      await context.close();
      await browser.close();
      throw error;
    }
  }

  async confirm(profile: AuthProfile): Promise<SessionStatus> {
    return this.confirmFor(profile, loadAuthConfig(profile));
  }

  async confirmEnvironment(id: string, config: AuthConfig): Promise<SessionStatus> {
    return this.confirmFor(`environment:${id}`, config);
  }

  private async confirmFor(key: string, config: AuthConfig): Promise<SessionStatus> {
    const pending = this.pending.get(key);
    if (!pending) throw new Error("没有等待确认的登录窗口，请先点击“打开扫码登录”。");
    try {
      await verifyAuthenticatedPage(pending.page, config);
      await mkdir(dirname(config.storageStatePath), { recursive: true, mode: 0o700 });
      await pending.context.storageState({ path: config.storageStatePath });
      await chmod(config.storageStatePath, 0o600);
      return { profile: key, state: "valid", storageStatePath: config.storageStatePath, message: "登录态已保存并验证有效。" };
    } finally {
      this.pending.delete(key);
      await pending.context.close();
      await pending.browser.close();
    }
  }

  async cancel(profile: AuthProfile): Promise<SessionStatus> {
    return this.cancelFor(profile, loadAuthConfig(profile));
  }

  async cancelEnvironment(id: string, config: AuthConfig): Promise<SessionStatus> {
    return this.cancelFor(`environment:${id}`, config);
  }

  private async cancelFor(key: string, config: AuthConfig): Promise<SessionStatus> {
    const pending = this.pending.get(key);
    if (pending) {
      this.pending.delete(key);
      await pending.context.close();
      await pending.browser.close();
    }
    return this.statusFor(key, config);
  }
}
