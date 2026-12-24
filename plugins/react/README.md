# react 插件

React 前端编码规范插件：编码方法论 + PostToolUse 红线 lint hook。跨项目通用（规则真相源在本插件 reference，不读项目本地 rules）。

## 组成

- **skills/**：
  - `react-coding-style`：编码方法论主入口（目录组织 / 组件库选型 / 复杂交互组件 / 状态管理 / 就近 API / 分批编码与 Gate）。
- 注释门由项目 `eslint-plugin-jsdoc` 在 `pnpm lint` 机械强制。
- 分层方向（pages/ 域间互引、共享层反向引页面）与参数上限由 `eslint-plugin-boundaries` + `import/no-cycle` + `max-params` 在 lint 与类型检查里机械强制。
- 语义类规范（组件拆分、状态选型、性能、目录组织 pages/ + 共享层……）靠 skill。
- **每批性能影响评估（硬约束）**：四问必做并留结论，细则见 react-coding-style；判定为「有」加载 `vercel:react-best-practices`。
- **Stop 收尾复查 + 状态与失败模式**：Stop hook（`hooks/scripts/nexusops-host.sh lint react react ts,tsx,js,jsx,mjs,cjs profile.json stop`）轮次结束时对 git 工作区未提交改动（含未跟踪文件）跑同一套引擎——有 ERROR 拦截 → `decision: block` 续跑一轮修复（`stop_hook_active` 护栏防循环，复查器自身失败静默不锁会话）；仅 WARN 不拦（W 已由 PostToolUse 对改动文件报过，Stop 不重复，工作区长期 dirty 也不刷屏）
- **SessionStart 健康探测 + 测试伴随提醒**：会话启动探测 nexusops-host / Node 是否就绪（缺失经 additionalContext 一次性提示，门禁不假绿）；PostToolUse 改实现文件而本会话未动测试时提醒补测（会话内一次、不阻断）。

## 来源

- 分层方向机器门与参数上限基线的实践参考：阿里技术《[AI 写代码越来越快，谁来守住章法？](https://mp.weixin.qq.com/s/jwPPuBWg6J9mu89rBXAXrQ)》（2026-11-17，源自 Uncle Bob 直播及其开源工具族）。

## lint 规则（nexusops-plugins 引擎执行）

4 条规则（R01 / R04 / R06 / R07）与 ts 通用规则由预设仓 `nexusops-claude-plugins-preset` 维护；项目在 `project.yaml` 声明 `nexusops.preset` 后，CLI 自动加载。`nexusops-plugins list` 看总表，`nexusops-plugins explain <规则ID>` 定位规则与文档；台账随预设仓 `docs/rules/react/` 与 `docs/rules/ts/`。

跨框架通用规则（雪花 ID / CSS 硬编码色值 / 内联 style / 硬编码 px，ts 栈 4 条）在 ts 栈，`--stack react` 时自动并入。

手动全量：`nexusops-plugins lint <路径>`（可选 `--stack react` 收窄）。

## 手动全量扫描

```bash
nexusops-plugins lint <file.tsx|.ts|.css | dir>
```

退出码 0=干净或仅提醒（WARN）、1=有红线（ERROR）违规；输出 `file:line: [规则 ID] 提示`。目录递归自动跳过 `node_modules/` / `.umi/` / `.umi-production/` / `dist/` 等。gitignored 文件默认仍在枚举面内（构建产物留在工作区时单栈跑会拉进噪声）；加 `--respect-gitignore`（CLI ≥ 1.2.0）按 `.gitignore` 过滤。

## 维护约定

- hook 失败静默（exit 0），绝不阻塞 Claude——红线（ERROR 档）反馈经 PostToolUse exit 2 送 stderr、提醒（WARN 档）经 `hookSpecificOutput.additionalContext` 注入，均非阻断。
- lint 只收**模式匹配可查、无需语义理解**的规则；语义类规则进 skill，不塞 lint。
- R07 的前缀走 `project.yaml` 的 `nexusops.rules.css_prefix`（未配置不查，读取用 `nexusops-plugins config rules.css_prefix`）；css 自定义变量前缀（`--<前缀>-*`）噪声大不进 lint，靠 skill + agent Grep。
- 色值规则精度取舍：ts 裸 hex 不查（固定分类色板常量文件是合法场景），只查 className 类名、css、内联 style 三处。
- 版本/描述改动须同步 `plugin.json` 与根 `marketplace.json`（逐字一致）。
