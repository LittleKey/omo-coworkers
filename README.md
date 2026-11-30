# omo-coworkers

`omo-coworkers` 是面向 OpenChamber（`>=2.8.0`，Node `>=20`）的配置工作台扩展，用于在面板中维护个人 `oh-my-opencode-slim` 原生配置。扩展当前仅保留**单一原生 JSON 配置链路**：内置唯一默认配置 → 私有原生草稿 → 预览与整份覆盖发布，包含响应式面板（`角色` / `设置`）、宿主侧配置服务（`runtime: "host"`）、OpenCode 守卫插件与随包技能。

开发者可在 `角色` 页只读查看当前草稿直接定义的角色与本地 CLI 模型目录参考，在 `设置` 页直接编辑完整原生 JSON / JSONC 配置：

- **唯一默认配置源**：[openchamber/native-config/defaults/oh-my-opencode-slim.json](openchamber/native-config/defaults/oh-my-opencode-slim.json)（内置 10 个普通角色、2 个便携 ACP 代理、`disabled_agents: []`、`council.presets.default` 双席位映射及角色描述/路由字段）。
- **扩展私有草稿**：保存于 `$OPENCHAMBER_SERVICE_DATA_DIR/native-v1/`（`0700`/`0600`）。
- **全局写入目标**：默认配置根（`$XDG_CONFIG_HOME/opencode` 或 `~/.config/opencode`）下的 `oh-my-opencode-slim.jsonc`（优先）或 `oh-my-opencode-slim.json`。

## 核心能力与边界

- **双页直编与私有草稿**：
  - `角色` 页仅只读展示草稿文本中直接定义的 `agents` / `acpAgents` 与模型目录参考，不展平预设、不提供逐字段表单。
  - `设置` 页提供完整原生文本编辑、显式 `查看内置默认` / `重置为内置默认` / `导入全局为草稿`、默认关闭的 `允许写入全局配置` 与 `claudeGuard` 开关，以及默认关闭的仅内存诊断元数据（30 分钟自动关闭）。
  - 编辑器通过 300ms 防抖自动保存未完成语法文本到私有草稿；扩展升级不会改写已有 `native-v1/` 草稿，旧版状态与自定义备份保持原位且不自动导入。
- **手动复制导出**：`导出草稿原文` 会打开纯文本弹窗，**需由用户手动复制并在写盘或卸载前自行保存为本地文件**（不提供浏览器自动下载、自动备份或服务端文件导出）。
- **严格校验、整份覆盖发布与提示词保护**：
  - 预览与写盘前依据随包 OMO `3.0.8` 规则执行严格校验（严于运行态宽容加载器），不宣称未来版本兼容或运行态可用。
  - 发布按预览固定的完整原文整体覆盖全局目标文件，删除草稿中缺失的键并替换原有注释；**不保存全局旧值、不自动创建写前备份、也不提供自动回滚或热重载**。
  - 写盘先按 `manifest.json` 校验并补齐 7 份冻结提示词文件（以 [openchamber/plugin/roles/document-writer.md](openchamber/plugin/roles/document-writer.md) 为单一源，另含 5 份 `_append.md` 与 `lark-operator.md`；**若目标目录存在内容不同的 Markdown 或冲突配置则拒绝自动改写/覆盖并报 `409 PERSONAL_CONTENT_BLOCKED`**），再覆盖原生配置文件，最后单独更新 `.omo-coworkers/behavior.json`（非原子整体，中途失败须手动排查恢复）；完成后须手动重载 OpenCode 并核验。
- **插件钩子、安全拒绝与宿主 CLI 目录**：
  - OpenCode 插件（`openchamber/plugin/index.mjs`）仅注册 `claudeGuard` 守卫钩子；**旧版 `writer` 运行时改写逻辑与环境变量开关已移除且不再执行**，`.omo-coworkers/behavior.json` 中的历史 `writerTransformEnabled` 字段仅接受 `false`（非 `false` 失败关闭）。
  - 已退役的旧编辑路由（返回 HTTP `410 API_RETIRED`）与旧日志阻断（`LEGACY_RECOVERY_REQUIRED`）均属**安全拒绝机制**，并非旧写入器或自动迁移入口。
  - 扩展不含 `provides: ["opencode"]` 代理权限；`runtime: "host"` 以当前用户完整 Node 权限运行，**不是操作系统沙箱**。模型目录按请求目录调用本地 `opencode` CLI（`source: "host-cli"`、`provenance: "unverified"`），不证明当前 OpenChamber 运行时或 `PATH` 可用性。

## 当前状态与文档索引

- **当前状态**：`9.0.0` 版本基线（API v5；移除旧版配置接口与 `writer` 转换链的单一原生 JSON 重构版本）。单链清理代码与安全/恢复边界已获**独立 Oracle 静态审查 PASS**，仓库全套离线单测执行退出码 `0`：**116 项中 115 项通过、0 项失败、1 项跳过**（显式选用已安装 `oh-my-opencode-slim@3.0.8` 与 `@openchamber/web@2.8.1` 检查夹具；唯一跳过项为需自备 `WORKBENCH_PLAYWRIGHT` 的可选真实浏览器 CSS 颜色/对比度检查，未自动安装浏览器，未声称通过）。安装后行为、真实宿主加载、真实 `opencode` CLI 探测、模型/ACP 执行、手动重载生效及实机设备视觉等真实运行态均尚待核验。
- **详细文档**：
  - 安装权限、操作流程、字节/容量上限、确认项、恢复边界与停止托管卸载步骤见 [INSTALL.md](INSTALL.md)。
  - 源码结构、API/模块摘要与历史来源见 [SOURCES.md](SOURCES.md)。
  - 现行单链工作台架构与状态协议见 [docs/configuration-workbench-design.md](docs/configuration-workbench-design.md)。
  - 现行默认配置逐项决议与能力边界见 [docs/default-configuration-checklist.md](docs/default-configuration-checklist.md)。
