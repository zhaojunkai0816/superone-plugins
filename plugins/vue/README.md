# vue 插件

Vue 前端编码方法论 skill + PostToolUse 红线 lint hook。跨项目通用（Vue 3 组合式 API 基线，规则真相源在本插件 reference，不读项目本地 rules）。

> **技术栈基线：Vue 3.5 + 组合式 API + Pinia 4 + Vite 8 + TypeScript 6。** Vue 2 / options API / Vuex 只做迁移指引（新代码不写、改到即迁）；本插件不为 Vue 2 提供双轨支持。

## 组成

- **skills/**：vue skill 矩阵——
  - `vue-coding-style`：主方法论（目录落位 / SFC 结构 / 命名 / 依赖方向 / 路由 / lint / 注释三层，含分层边界基线，配置由项目脚手架落地；注释门由项目 `eslint-plugin-jsdoc` 在每批的 `pnpm lint` 里机械强制）。
  - `vue-pinia`：Pinia setup store/storeToRefs/$patch/Vuex 存量迁移。
  - `vue-performance`：先取证再优化、排查顺序、虚拟滚动/shallowRef、前后对比。
  - `vue-test`：Vitest + @vue/test-utils。
- 语义类规范（组合式 API 写法、组件拆分、状态选型、目录组织 views/ + 共享层……）靠 skill。
- **每批性能影响评估（硬约束）**：`vue-coding-style`「分批编码与四步验证」的性能影响四问（渲染放大 / 列表与数据规模 / 请求与响应式开销 / 包体积与加载）必做并留结论；判定为「有」加载 `vue-performance` 逐条对照。
- **Stop 收尾复查 + 状态与失败模式**：Stop hook（`hooks/scripts/nexusops-host.sh lint vue vue ts,js,tsx,jsx,vue,mjs,cjs profile.json stop`）轮次结束时对 git 工作区未提交改动（含未跟踪文件）跑同一套引擎——有 ERROR 拦截 → `decision: block` 续跑一轮修复（`stop_hook_active` 护栏防循环，复查器自身失败静默不锁会话）；仅 WARN 不拦（W 已由 PostToolUse 对改动文件报过，Stop 不重复，工作区长期 dirty 也不刷屏）
- **SessionStart 健康探测 + 测试伴随提醒**：会话启动探测 nexusops-host / Node 是否就绪（缺失经 additionalContext 一次性提示，门禁不假绿）；PostToolUse 改实现文件而本会话未动测试时提醒补测（会话内一次、不阻断）。

## 来源

- 分层方向机器门与参数上限基线的实践参考：阿里技术《[AI 写代码越来越快，谁来守住章法？](https://mp.weixin.qq.com/s/jwPPuBWg6J9mu89rBXAXrQ)》（2026-11-17，源自 Uncle Bob 直播及其开源工具族）。

## lint 规则（nexusops-plugins 引擎执行）

vue 栈当前无专属规则；跨框架通用规则（雪花 ID / CSS 硬编码色值 / 内联 style / 硬编码 px，ts 栈 4 条）由预设仓 ts 包提供，`--stack vue` 时生效：`nexusops-plugins list` / `nexusops-plugins explain <规则ID>`；
ts 规则台账随预设仓 `docs/rules/ts/` 维护。
手动全量：`nexusops-plugins lint <路径>`（可选 `--stack vue` 收窄）。

## 手动全量扫描

```bash
nexusops-plugins lint <file.vue|.ts|.css | dir>
```

退出码 0=干净或仅提醒（WARN）、1=有红线（ERROR）违规；输出 `file:line: [规则 ID] 提示`。目录递归自动跳过 `node_modules/` / `.nuxt/` / `dist/` 等。gitignored 文件默认仍在枚举面内（构建产物留在工作区时单栈跑会拉进噪声）；加 `--respect-gitignore`（CLI ≥ 1.2.0）按 `.gitignore` 过滤。

## 维护约定

- hook 失败静默（exit 0），绝不阻塞 Claude——红线（ERROR 档）反馈经 PostToolUse exit 2 送 stderr、提醒（WARN 档）经 `hookSpecificOutput.additionalContext` 注入，均非阻断。
- lint 只收**模式匹配可查、无需语义理解**的规则；语义类规则进 skill，不塞 lint。
- 版本/描述改动须同步 `plugin.json` 与根 `marketplace.json`（逐字一致）。
