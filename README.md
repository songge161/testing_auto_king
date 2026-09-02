# Testing Auto King

面向低代码/零代码配置系统的 AI 辅助 E2E 测试基础框架。

设计原则：稳定断言优先，AI 视觉仅作为受控降级策略；每次运行保留可审计证据。

## 已包含的骨架

- TypeScript + Playwright 浏览器执行器；
- YAML 测试 DSL 与静态校验；
- `semantic`、`semantic_then_vision` 执行策略路由；
- 可替换的 AI 视觉适配接口（默认关闭，避免未经配置的模型调用）；
- Fastify Gateway：健康检查、用例列表、异步触发与任务查询；
- 运行证据：步骤结果、截图、Playwright trace、JSON 摘要；
- 一个审批流程示例用例。

## 快速开始

```bash
npm install
npx playwright install chromium
cp .env.example .env
npm run check
npm run start
```

启动后可访问：

```bash
curl http://127.0.0.1:3001/health
curl http://127.0.0.1:3001/api/cases
curl -X POST http://127.0.0.1:3001/api/runs \
  -H 'content-type: application/json' \
  -d '{"caseId":"approval.amount-over-500k.requires-director"}'
```

浏览器打开 `http://127.0.0.1:3001/` 可使用本机控制台管理 `config/environments.json`：为每个 Java 测试空间设置关键词、配置中心、测试入口和受控登录态路径。任务的“测试信息”在运行前必须唯一命中一个环境；未命中或命中多个环境时会被阻止，避免误跑到 Dev5 或生产环境。

控制台分为“管理”和“任务与监控”两个 Tab：前者维护环境和用例，后者读取 OA 全流程内容、展示路由结果和轮询运行状态。Tab 切换不会重建页面，因此已读取的任务内容会保留。

环境匹配同时支持关键词和 `testEntryUrl` 的域名：测试信息出现 `dev5` 或 `java-dev5.vc800.net` 都会命中 Java Dev5。匹配仅使用“测试信息”字段，流程中的其他描述不会被用于猜测目标地址。

控制台和 `npm run task:route -- '<OA任务详情URL>'` 会使用 OA 的受控登录态，完整读取当前已渲染的流程详情，并从其中**精确读取“测试信息”字段**后再路由。控制台会在本机展示完整流程文本、该字段原文和路由结果；原始内容、截图和 trace 也保存在 Git 忽略的 `artifacts/oa-task-route/` 私有目录，且不会输出到对话或普通服务日志。

运行需要目标测试系统可访问，并通过 `APP_BASE_URL` 配置其地址。执行证据会写入 `artifacts/<run-id>/`。

## 外部 AI 视觉模型

运行时视觉模型与当前对话助手无关。`VLM_PROVIDER=pepm` 或 `openai-compatible` 时，执行器会在语义定位失败且步骤声明 `semantic_then_vision` 的情况下，向配置的外部视觉模型发送**当前视口截图**和最小目标描述。模型仅返回定位决策；实际点击、输入和后续断言仍由 Playwright 完成。

先运行以下命令验证模型连通性；它只使用本地生成的无敏感测试页面：

```bash
npm run vision:check
```

真实页面调用前，须确认截图可按公司数据策略发送到该模型网关。模型响应、截图和 trace 仅保存在被 Git 忽略的 `artifacts/` 中。

## 扫码登录与会话复用

扫码登录只在首次建立会话时由真人完成；测试不会尝试模拟扫码、截取二维码 Token 或绕过 SSO。

1. 在 `.env` 设置 `APP_BASE_URL`，并按需要补充 `AUTH_LOGIN_URL` 与 `AUTH_PROBE_URL`。
2. 为成功后的页面设置至少一个判定条件：推荐 `AUTH_SUCCESS_SELECTOR`（例如待办列表的稳定 `data-testid`）；也可设置 `AUTH_SUCCESS_URL_INCLUDES`。
3. 运行 `npm run auth:login`，在弹出的浏览器中扫码，确认已经进入任务页后回到终端按 Enter。
4. 运行 `npm run auth:check` 验证会话有效。

若配置空间和测试执行要使用不同账号，可在 `.env` 中设置 `CONFIG_AUTH_*`、`TEST_AUTH_*`（未设置的字段会继承 `AUTH_*`），并分别执行：

```bash
npm run auth:login:config
npm run auth:check:config

npm run auth:login:runner
npm run auth:check:runner
```

前者用于只读勘察和管理隔离测试空间；后者用于发起、审批和校验测试实例。两个登录态均保存于本机 `secrets/auth/`，且不会提交 Git。

可在正式编写用例前运行 `npm run auth:inspect`，它会以只读方式截取已登录页面并保存 trace 到 `artifacts/auth-inspect/`。该命令不提取或输出待办正文，也不会触发页面操作。

对于 VC800 OA 的“我的待办”页，可运行 `npm run todo:read`。它仅读取当前已加载的列表行，并保存含实际字段的私有 JSON、Markdown 报告、截图和 trace 到 `artifacts/todo-read/`；不会点击任务、标记已读、加载更多或触发审批。待办内容可能包含个人和业务信息，结果文件只能保存在本机，不能提交或上传。

对某条已登录可访问的流程，可运行 `npm run flow:inspect -- '<流程URL>'` 进行只读视觉勘察。它不会审批或编辑流程，仅保存本地截图、页面结构摘要和 trace。

对于配置中心，使用配置账号运行 `npm run config:inspect -- '<配置中心URL>'`。该命令仅允许访问与 `CONFIG_AUTH_LOGIN_URL` 相同的域名；不会点击、保存、发布或修改任何配置。

登录态默认保存在 `secrets/auth/storage-state.json`，已被 Git 忽略。它包含 Cookie 和本地存储数据，不能提交、复制到聊天或作为普通测试制品上传。

## 目录

```text
cases/             版本化的业务测试用例（YAML）
src/
  dsl/             DSL Schema、加载和校验
  execution/       Playwright 执行器、策略路由、AI 适配接口
  application/     用例与运行任务编排
  gateway/         HTTP API
  cli/             本地校验命令
```

详细方案见 [开源技术调研与实施方案.md](./开源技术调研与实施方案.md)。
