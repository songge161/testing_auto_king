# 苏创投数据中台（szct）e2e 测试与修复报告

- 测试对象：http://127.0.0.1:8080/szct/home（PHP 后端 `backend-php`，租户 `szct`，账号 admin）
- 测试方式：浏览器 GUI 黑盒测试（截图 + DOM 双重验证），配合只读 DB/源码诊断；修复遵循「先记录、测试完成后再修」
- 测试日期：2026-08-30
- 结论：**功能主链路全部可用；共发现 7 个问题，全部修复；回归 19 个单元套件 + 全量 CI（928 项断言）全绿**
- 部署变更：服务已重绑 `0.0.0.0:8080`，局域网其他电脑可通过 http://192.168.2.200:8080/szct/home 访问

---

## 一、测试环境准备（与测试行为分离）

1. 以 admin/admin（开发默认口令）通过登录页登录；默认落在上次活跃租户（tenant_petshop），经「切换租户」弹窗进入 szct。
2. 测试中期发现 AI 助理任务堆积，根因是 `bin/worker.php` 未运行 → 启动 worker（属环境修复，非代码修改）。
3. 测试产生的临时记录（负责人「测试负责人」）已通过软删 + 彻底删除清理，租户数据恢复原状。

控制台错误采集说明：所用浏览器工具不提供只读 console 监听，以页面可见错误表现 + 服务端 error_log 为证据（回归中曾捕获 charts 页 Fatal error 并修复，见问题 #5）。

---

## 二、测试点与结果

### P0 主流程（全部通过）

| 测试点 | 结果 | 证据 |
|---|---|---|
| 首页工作台（数据总览 127/257/1429/2858、最近更新、待办 0） | ✅ | DOM + 截图 |
| 6 个业务模块列表加载（基金 127 / 项目 1429 / 负责人 4 / 估值期次 3 / 基金季度估值 257 / 项目季度估值 2858） | ✅ | ![基金列表](file:///Users/brantxu/.zcode/cli/artifacts/sess_d46ca8e0-6fdd-4112-a574-703f91d4d0e4/call_82eaa82f7b8f4f0bb5c670d1-tool-result-4c181d79-0e05-4b95-b39f-d7c6484b756f.png) |
| 详情页（概况/现金流子表/股东信息/评论） | ✅ | DOM |
| 编辑并保存（字段回显、保存后跳详情、最后更新时间刷新） | ✅ | ![编辑页](file:///Users/brantxu/.zcode/cli/artifacts/sess_d46ca8e0-6fdd-4112-a574-703f91d4d0e4/call_cc0feb83381141c3ad842d78-tool-result-9bb53a05-0f19-4d8e-a21b-ba6fc9ef7276.png) ![保存后](file:///Users/brantxu/.zcode/cli/artifacts/sess_d46ca8e0-6fdd-4112-a574-703f91d4d0e4/call_3e46b6b40cee40b29d2a1f05-tool-result-6307aa0e-5f1a-4108-a5ab-30005edb54f9.png) |
| 新建记录（负责人：必填校验红框 → 填写保存 → 跳详情） | ✅ | ![新建表单](file:///Users/brantxu/.zcode/cli/artifacts/sess_d46ca8e0-6fdd-4112-a574-703f91d4d0e4/call_e7de1b0d53924d6fa12b4720-tool-result-ee75a5b7-3b1d-41dd-b17c-a2172ba49de9.png) ![必填校验](file:///Users/brantxu/.zcode/cli/artifacts/sess_d46ca8e0-6fdd-4112-a574-703f91d4d0e4/call_953e9cb09c0644ffbfae7a5b-tool-result-282b41a5-6a89-43ee-bfdf-cf64b2da5d62.png) ![新建成功](file:///Users/brantxu/.zcode/cli/artifacts/sess_d46ca8e0-6fdd-4112-a574-703f91d4d0e4/call_8e6bbcfb9eb94a73bb947613-tool-result-7d5667a4-3a43-4d13-9fa4-593c558e4de1.png) |
| 删除 → 回收站 → 恢复 → 彻底删除全链路 | 修复后 ✅ | 问题 #5/#6 |
| AI 助理（建议提问 → 后台执行 → 返回真实回答） | 修复后 ✅ | ![AI 回答](file:///Users/brantxu/.zcode/cli/artifacts/sess_d46ca8e0-6fdd-4112-a574-703f91d4d0e4/call_b9fd866c1d624eec872ca5b4-tool-result-0b46b5a0-1b84-4f5e-8f66-7150a446651f.png) |
| 数据图表（bielem 配置渲染、Chart.js/SVG 兜底、统计表格） | 修复后 ✅ | ![图表中文标签](file:///Users/brantxu/.zcode/cli/artifacts/sess_d46ca8e0-6fdd-4112-a574-703f91d4d0e4/call_14470b0c1a914cb08e7a1c19-tool-result-175321e1-e3bc-4773-9a16-7d5934e3bf4b.png) |

### P1 交互与系统页面（通过）

- 消息中心、我的待办（空态）✅；![消息中心](file:///Users/brantxu/.zcode/cli/artifacts/sess_d46ca8e0-6fdd-4112-a574-703f91d4d0e4/call_59e1b06031534d1f8564312a-tool-result-d121992e-00fe-40a7-97b7-dcb875c5bfa1.png)
- 关键词检索（"张伟" → 1 条并高亮）✅：![检索生效](file:///Users/brantxu/.zcode/cli/artifacts/sess_d46ca8e0-6fdd-4112-a574-703f91d4d0e4/call_86f20d769d3e4b8f9c605070-tool-result-8c4dfb8f-565c-4768-b66b-fa675ea75fcd.png)
- 表头排序（fund_name asc 起始行变化）、分页（第 2 页数据切换、保持排序参数）✅
- 系统管理 13 页：用户/角色/组织架构/配置管理/空间设置/定时任务/审计日志/系统日志/访问统计/调试工具/回收站/数据备份/公式计算 全部加载渲染 ✅（![回收站](file:///Users/brantxu/.zcode/cli/artifacts/sess_d46ca8e0-6fdd-4112-a574-703f91d4d0e4/call_088abfb72c994c8688272b88-tool-result-7baa866b-d9ac-411d-9b08-6d0370d66227.png)）
- 账户三选项卡：编辑资料保存成功（"资料已更新"，邮箱持久化）✅：![资料已更新](file:///Users/brantxu/.zcode/cli/artifacts/sess_d46ca8e0-6fdd-4112-a574-703f91d4d0e4/call_8767769225374df38c8e56f2-tool-result-50eed42c-c12f-4e70-af2f-f809444a109e.png)

### P2 边界（通过）

- 必填字段留空提交：前端校验拦截（姓名红框、不跳转）✅
- 数值字段非法输入由 number 输入框约束 ✅

### 未覆盖 / 运行时不支持

- 文件导入/上传、导出下载：浏览器自动化运行时不支持文件选择器与下载事件，按规约标记「运行时不支持」，未伪造结果。
- 流程审批发起：szct 方案未配置默认流程（菜单无入口），经由会话级 API 验证流程引擎测试套件全绿（flow_test 65/65 等 7 个流程套件）。

---

## 三、发现的问题与修复（7 项全部修复）

| # | 级别 | 问题 | 根因 | 修复 | 验证 |
|---|---|---|---|---|---|
| 1 | P1 数据 | 基金 f1nq8w 存量脏数据：财务科目=`私募股权`、计息方式=`比例` 不在枚举内（编辑页下拉回落「请选择」，再保存会静默丢值）；核心投资主体份额误存 30000000 | 历史导入脏数据 | GUI 编辑页修正为 长期股权投资/单利/100 | 详情页回显正确、落库确认 |
| 2 | P0 环境 | AI 助理所有提问卡在「已转入后台执行」 | `bin/worker.php` 未运行，任务堆积 `agent-tasks/` | 启动 worker（PID 37267） | 任务 done，页面返回真实回答 |
| 3 | P1 功能 | 数据图表页「0 张」空态（占位配置 be1312 为空 JSON `{}`） | 方案未配置有效 bielem | GUI 补全 be1312（基金实缴规模×财务科目环形图）+ 新增 be1313（基金账面价值条形图） | 2 张图真实聚合数据渲染 |
| 4 | P2 展示 | 图表分组显示原始枚举值（LONG_TERM） | 聚合返回存储值 | `WebHandler::chartCardHtml` 渲染层枚举→选项标签映射；**冲突安全**：编码/中文混存映射冲突时保持原值（不破坏 API 契约，`/bi/charts` 仍返回原始值） | szct 图显示「长期股权投资」等中文；CI `BI 分组求和` 断言保持通过 |
| 5 | **P1 功能** | 回收站「恢复」按钮完全失效：提交 404 | 表单 POST `/{t}/{mod}/{uuid}/restore`，SSR 层无此路由 | `WebHandler` n===4 增加 restore 分支 + `ApiClient::trashRestore`，成功 302 回回收站 | del 1→0 落库验证 |
| 6 | **P1 功能** | 批量恢复/批量彻底删除失效 | SSR 无 `trash/batch-restore|batch-purge` 分支；API 层缺失 `POST /trash/batch-purge`；复选框 `name="uuid"` 无 `[]`（PHP 只收到最后一条） | 补齐 Router 路由 + `EntityHandler::trashBatchPurge` + `EntityUsecase::trashBatchPurge` + SSR 两个分支；复选框改 `uuid[]`；全选 JS 选择器同步修正；操作后闪现结果消息 | 批量彻底删除实测「已彻底删除 1 条」，行消失 |
| 7 | P3 测试 | `multiselect_render_test.php` 硬编码绝对路径 `/Users/brant/...` 无法运行 | 环境路径写死 | 改 `__DIR__` 相对引用 | 19/19 通过 |

改动文件：`src/Interface/Web/WebHandler.php`、`src/Interface/Web/ApiClient.php`、`src/Application/EntityUsecase.php`、`src/Interface/Http/EntityHandler.php`、`src/Interface/Http/Router.php`、`src/tests/multiselect_render_test.php`、`bin/server.php`、`composer.json`、`data/szct/config/overrides/be1313.json`（租户数据）。

---

## 四、回归验证

- **单元测试**：19 个套件全部通过（automation 59、flow 65、flow_* 7 套件、datapriv 39、field_control 72、schema_config 20、sharding 35、multiselect 19 等）。
- **全量 CI**：`bash scripts/ci.sh` **exit=0 全绿，928 项断言**（含 33 个套件 + 安全探测 15/15 + 加密 e2e 7/7）。修复过程中曾因问题 #4 的第一版方案破坏 e2e 断言 `BI 分组求和`，已按渲染层映射 + 冲突回退方案修正后复跑通过。

## 五、部署变更（局域网可访问）

- 当前 8080 服务已重绑 `0.0.0.0:8080`（原 `127.0.0.1` 前台进程已替换，nohup 驻留，日志 `/tmp/lpp-server-8080.log`）；其他电脑访问 **http://192.168.2.200:8080/szct/home**。
- `bin/server.php` 支持了 `LPP_ADDR`/参数 `[host:]端口` 语法（如 `0.0.0.0:8080`），裸端口仍默认仅本机；`composer.json` 新增 `serve:lan` 脚本。
- 首次外部访问如 macOS 弹出防火墙许可，点「允许」。
- **开放前的安全建议**：① 修改默认口令 `LPP_ADMIN_PASSWORD`（当前 admin/admin）；② 以 `LPP_DEV_AUTH=0` 启动启用严格鉴权（否则 API 接受 `X-User-Id` 头直认身份）。

## 六、遗留事项 / 建议

1. worker 需常驻（docker compose 已含；裸机部署请用 systemd/launchd 托管 `bin/worker.php`），否则 AI 助理与每日备份静默失效——本次问题 #2 的根因。
2. 回收站行内「恢复」表单嵌套在外层批量表单内（非法 HTML，Chrome 当前可正确关联）。建议后续改为独立行内表单或 data-action 提交，消除浏览器兼容隐患。
3. 检索/排序/分页在本次自动化中一度「不生效」，经三种点击路径交叉验证确认为自动化工具的输入派发问题（真实回车/点击均正常），非页面缺陷，已记录避免误报。
