# omo-coworkers

`omo-coworkers` 是面向 OpenChamber（`>=2.8.0`，Node `>=20`）的配置工作台扩展，用于在面板中管理个人 `oh-my-opencode-slim` 配置，包含响应式面板（`角色` / `设置`）、宿主侧配置服务（`runtime: "host"`）、OpenCode 行为插件与随包技能。

开发者通过 `角色` 页只读查看当前直接定义的角色与本地 CLI 模型参考，在 `设置` 页编辑完整原生 JSON / JSONC 配置：

- **默认配置源**：[openchamber/native-config/defaults/oh-my-opencode-slim.json](openchamber/native-config/defaults/oh-my-opencode-slim.json)（内置 10 个普通角色、2 个便携 ACP 代理、`disabled_agents`、`council` 默认席位与随包提示词路由）。
- **扩展私有草稿**：保存于 `$OPENCHAMBER_SERVICE_DATA_DIR/native-v1/`。
- **全局写入目标**：默认配置根（`$XDG_CONFIG_HOME/opencode` 或 `~/.config/opencode`）下的 `oh-my-opencode-slim.jsonc`（优先）或 `oh-my-opencode-slim.json`。

## 核心能力与边界

- **双页直编与私有草稿**：
  - `角色` 页仅展示当前草稿直接解析的 `agents` / `acpAgents` 与模型目录参考，不展平预设也不提供逐字段表单。
  - `设置` 页提供完整原生文本编辑、显式 `查看内置默认` / `重置为内置默认` / `导入全局为草稿`、默认关闭的 `允许写入全局配置` 与 `claudeGuard` 开关，以及默认关闭的仅内存诊断元数据。
  - 编辑器支持防抖自动保存未完成的文本到私有草稿；扩展升级不会改写已有 `native-v1/` 草稿，旧版 v4 状态与自定义备份保持原位且不自动导入。
- **手动复制导出**：`导出草稿原文` 会打开纯文本弹窗，**需由用户手动复制并在写盘或卸载前自行保存为本地文件**（不提供浏览器自动下载或服务端文件导出）。
- **严格校验与整份覆盖发布**：
  - 预览与写盘前依据随包 OMO `3.0.8` 规则执行严格校验（严于运行态宽容加载器），不宣称未来版本兼容或运行态可用。
  - 发布按预览固定的完整原文整体覆盖全局目标文件，删除草稿中缺失的键并替换原有注释；**不保存全局旧值、不自动创建写前备份、也不提供自动回滚**。
  - 写盘先校验并补齐 7 份冻结外部提示词文件，再覆盖原生配置文件，最后单独更新 `.omo-coworkers/behavior.json`（非原子整体，中途失败须手动排查恢复）；完成后须手动重载 OpenCode 并核验。
- **宿主权限与 CLI 目录**：
  - 扩展不含 `provides: ["opencode"]` 代理权限；`runtime: "host"` 以当前用户完整 Node 权限运行，**不是操作系统沙箱**。
  - 模型目录按请求目录调用本地 `opencode` CLI（`source: "host-cli"`、`provenance: "unverified"`），不证明当前 OpenChamber 运行时或 `PATH` 可用性。

## 当前验证状态与文档索引

- **当前状态**：`8.0.3`（API v5）处于仓库未提交、未安装、未发布状态（不构成发布授权）。独立 Oracle 终审复审（第 2/2 轮）已在普通正确性、安全/隐私/权限及持久化与恢复边界均给出 **PASS**（`R1`–`R6` 均已闭环验证）；此后仓库全套离线单测执行 1 次退出码 `0`，**261 项共 260 项通过、0 项失败、1 项跳过**（显式选用已安装 `oh-my-opencode-slim@3.0.8` 与 `openchamber@2.8.1` 解析夹具；唯一跳过为需自备 `WORKBENCH_PLAYWRIGHT` 的可选浏览器 CSS 对比度/调色板检查，未声称通过）。已选 8 项全局配置与提示词哈希未变、dotfiles 保持干净，但**真实宿主加载、真实 CLI/模型/ACP 执行、手动重载生效及实机视觉均尚待验证**。
- **详细文档**：
  - 操作流程、字节/容量上限、确认项、恢复边界与停止托管卸载步骤见 [INSTALL.md](INSTALL.md)。
  - 源码结构、API/模块摘要、测试基线与历史来源见 [SOURCES.md](SOURCES.md)。
  - 设计演进与原生重构说明见 [docs/configuration-workbench-design.md](docs/configuration-workbench-design.md)（第 9.2 节取代第 1–9.1 节）。
  - 默认配置 68 项历史基线及现行归属说明见 [docs/default-configuration-checklist.md](docs/default-configuration-checklist.md)。
