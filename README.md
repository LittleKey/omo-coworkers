# omo-coworkers

`omo-coworkers` 是面向 OpenChamber（`>=2.8.0`，Node `>=20`）的配置工作台扩展，用于在面板中维护个人 `oh-my-opencode-slim` 原生配置。扩展保持**单一独立默认配置链**：以平铺原生默认配置为唯一编辑源，在扩展私有目录维护未转换草稿，并在发布时编译为受管 `preset` 增量更新全局配置；包含响应式面板（`角色` / `设置`）、宿主侧配置服务（`runtime: "host"`）、OpenCode 守卫插件与随包技能。

- **唯一默认配置源**：[openchamber/native-config/defaults/oh-my-opencode-slim.json](openchamber/native-config/defaults/oh-my-opencode-slim.json)（内置 10 个普通角色、`disabled_agents: []`、2 个便携 ACP 代理含 `claude` 五项便携 `env`、`council.presets.default` 双席位映射 `gpt-6-astra` 与 `gemini-4-neon` 及角色描述/路由字段）。
- **扩展私有草稿**：保存于 `$OPENCHAMBER_SERVICE_DATA_DIR/native-v1/`（`0700`/`0600`），保持平铺独立格式。
- **全局写入目标**：默认配置根（`$XDG_CONFIG_HOME/opencode` 或 `~/.config/opencode`）下的 `oh-my-opencode-slim.jsonc`（优先）或 `oh-my-opencode-slim.json`。

## 核心能力与边界

- **逐字段角色编辑与高级原文草稿**：
  - `角色` 页按 JSON 字段类型逐行编辑 `agents`、`acpAgents` 与 `council`（字符串/长文本、严格有限数字、布尔、嵌套对象与数组），局部修改 JSONC 值区间并保留兄弟字段、注释与格式。`model` / `wrapperModel` 与 `variant` 支持自由手填，并结合本地 CLI 模型目录提供可选补全（不依赖下拉框或目录可用性）；字段未完成输入仅保留于本页内存并阻止预览发布，不强行改写草稿。
  - `设置` 页保留完整原生 JSON / JSONC 编辑区（`高级原文`）、显式 `查看内置默认` / `重置为内置默认` / `导入全局为草稿`（将当前全局激活预设与根 `agents` 展平提取为独立平铺草稿；若选中预设或其 `extends` 父链最终解析后的有效 `marketplace` 激活列表非空，则报 `409 UNSUPPORTED_PRESET_IMPORT` 拒绝并保留原私有草稿与全局配置不变；子链清空激活或未选中的其他预设不触发阻断）、默认关闭的 `允许写入全局配置` 与 `claudeGuard` 开关，以及默认关闭的仅内存诊断元数据（30 分钟自动关闭）。
  - 编辑器通过 300ms 防抖自动保存未完成语法文本到私有草稿；扩展升级不会改写已有 `native-v1/` 草稿，旧版状态与自定义备份保持原位且不自动导入。
- **手动复制导出**：`导出草稿原文` 会打开纯文本弹窗，**需由用户手动复制并在写盘或卸载前自行保存为本地文件**（不提供浏览器自动下载、自动备份或服务端文件导出）。
- **受管 Preset 增量发布与提示词保护**：
  - 维护源中禁止直接包含顶层 `preset` / `presets`（报 `409 SOURCE_PRESET_UNSUPPORTED`）；因 OMO `3.0.8` 预设 schema 采用严格互斥联合（`z4.xor`，`{ agents: {} }` 会同时匹配平铺与结构化分支），私有自动保存允许空对象或未完成文本，显式导入仍须通过原生校验；二者均不自动补填占位角色，仅在 `agents` 缺失或为空的预览与发布阶段快速失败（`409 EMPTY_AGENT_PRESET`，无 WAL）。预览与写盘依据随包 OMO `3.0.8` 规则校验源文本与增量合并后的候选配置，严于运行态宽容加载器。
  - 发布使用 `jsonc-parser` 读取现有全局目标并执行增量编辑：整体写入 `presets["omo-coworkers"].agents` 并切换根 `preset` 为 `"omo-coworkers"`；`acpAgents`、`council` 与 `disabled_agents` 按作用域增量更新到全局根——**源中显式声明的字段（含标量、数组及 `council.presets[name]` 命名席位表整体替换）按预览覆盖目标对应字段**，对象逐叶合并以保留未声明的 `cwd`、`env` 中未提及凭据、其他 `presets`、根 `agents`、未知兄弟键、注释及源中未提及的根字段。
  - 若全局根 `agents` 与受管预设存在冲突，或因权限结构/顺序、技能指令与未知默认/本地技能包含而**无法证明兼容**时，**保守拒绝发布并报 `409 ROOT_AGENT_OVERRIDES`**，绝不擅自改写或删除根 `agents`；仅在可证明相同或兼容时允许共存（源未声明权限或技能字段时，无关根授权不触发接管阻断）。
  - 预览持久化（`format: 6`）仅存受管源与哈希元数据，**不落盘拷贝包含无关全局凭据的编译候选、写前全局镜像或差异**；写盘时在锁内重新内存编译并经原子文件替换落盘（**不创建写前备份、无自动回滚或热重载**）。写盘前先校验补齐 7 份冻结提示词（[openchamber/plugin/roles/document-writer.md](openchamber/plugin/roles/document-writer.md) 为单一源，另含 5 份 `_append.md` 与 `lark-operator.md`；**内容冲突报 `409 PERSONAL_CONTENT_BLOCKED`**），最后按需单独更新 `.omo-coworkers/behavior.json`（三步非原子整体）；完成后须手动重载 OpenCode。
- **插件钩子、安全拒绝与宿主 CLI 目录**：
  - OpenCode 插件（`openchamber/plugin/index.mjs`）仅注册 `claudeGuard` 守卫钩子；**旧版 `writer` 运行时改写逻辑与开关已移除**，`.omo-coworkers/behavior.json` 中的 `writerTransformEnabled` 仅接受 `false`。
  - 已退役旧编辑路由（`410 API_RETIRED`）与旧日志阻断（`LEGACY_RECOVERY_REQUIRED`）均属**安全拒绝机制**；已记录的 `format: 5` 操作记录保持仅查询语义。
  - 扩展不含 `provides: ["opencode"]` 代理权限；`runtime: "host"` 以当前用户完整 Node 权限运行，**不是操作系统沙箱**。模型目录按请求目录调用本地 `opencode` CLI（`source: "host-cli"`、`provenance: "unverified"`），不证明当前 OpenChamber 运行时或 `PATH` 可用性。

## 当前状态与文档索引

- **当前状态**：`9.1.0`（API v5）的受管 `preset` 增量发布、默认配置更新与逐字段角色编辑已通过独立 Oracle 复审（正确性、安全/权限/隐私、持久化均 PASS），全套离线测试 **149 项中 148 项通过、0 失败、1 项跳过**。跳过项是需 `WORKBENCH_PLAYWRIGHT` 的可选真实浏览器 CSS 检查；此前仅针对未改 CSS 的浏览器证据不代表完整新界面验证。扩展安装、真实宿主/模型/ACP、重载生效与实机视觉仍未验证。
- **详细文档**：
  - 安装权限、操作流程、字节/容量上限、确认项、恢复边界与停止托管卸载步骤见 [INSTALL.md](INSTALL.md)。
  - 源码结构、API/模块摘要与历史来源见 [SOURCES.md](SOURCES.md)。
  - 现行工作台架构与状态协议见 [docs/configuration-workbench-design.md](docs/configuration-workbench-design.md)。
  - 现行默认配置逐项决议与能力边界见 [docs/default-configuration-checklist.md](docs/default-configuration-checklist.md)。
