# 前端标准共享段（React / Vue / 纯静态）

> superteam:project-scaffold 前端 standards 的共享部分：带 OpenAPI 后端的契约接线与 prettier 格式基线。栈差异见 [react.md](react.md) / [vue.md](vue.md) / [vanilla.md](vanilla.md)。

## 契约生成接线

带 OpenAPI 后端的全栈项目必配；纯前端跳过。

- 仓库根 `openapi.json` 快照是前后端契约唯一交付真相（快照导出与门接线查 [java.md](java.md)）；本包只接消费端。
- devDependencies 加 `openapi-typescript`（^7）；端点常量生成脚本从 [`assets/frontend/gen-api-endpoints.mjs`](../assets/frontend/gen-api-endpoints.mjs) 原样复制到项目根 `scripts/gen-api-endpoints.mjs`（只取快照 `paths` 与 `operationId`：按路径资源段分组、按 `operationId` 去掉分组 camelCase 前缀派生语义动作键，生成 `ENDPOINTS.<GROUP>.<ACTION> = URLS.<URL_KEY>`，如 `usersList` → `ENDPOINTS.USERS.LIST`、`usersDetail` → `ENDPOINTS.USERS.DETAIL`；每条 path 在生成文件内 `URLS` 只写一次、同 URL 多操作共享引用；公共挂载前缀自动跳过或用 `--prefix` 指定，前缀只影响键名不影响值；`satisfies` `Record<string, Record<string, keyof paths>>`；`operationId` 缺分组前缀、非 GET / POST、首段为参数段、缺路径或键撞名直接报错；不守该命名约定的外部 OpenAPI 用 `--leaf path` 退回路径派生），scripts 加两条（scripts 工作目录在包根，快照在仓库根，包更深时相对路径跟着调）：

```json
"openapi:gen": "openapi-typescript ../openapi.json -o src/api/schema.gen.ts && node ../scripts/gen-api-endpoints.mjs --spec ../openapi.json --out src/api/endpoints.gen.ts",
"openapi:check": "mkdir -p node_modules/.cache && openapi-typescript ../openapi.json -o node_modules/.cache/schema.check.ts && diff src/api/schema.gen.ts node_modules/.cache/schema.check.ts && node ../scripts/gen-api-endpoints.mjs --check --spec ../openapi.json --out src/api/endpoints.gen.ts"
```

- 生成物落顶层共享层 `src/api/`：`schema.gen.ts`（类型）与 `endpoints.gen.ts`（语义键 URL 常量，按资源分组嵌套如 `ENDPOINTS.USERS.LIST` / `ENDPOINTS.AUTH.LOGIN`，同 URL 多操作共享内部 `URLS` 常量），均入库、diff 可评审、`.gen.ts` 后缀标明禁手改，并加入 eslint / prettier 忽略；项目检查薄入口（Gate2）加契约过期门步骤跑 `openapi:check`。
- 请求层与消费纪律：客户端统一用 axios 封装传输层，按 HTTP 方法暴露 `apiGet` / `apiPost` / `apiPostJson` / `apiPostForm` 等函数（方法由函数名决定，不写进端点常量或调用点；路径参数 `{param}` 填充、URL 编码、查询串、鉴权头、响应信封与错误归一都在客户端统一处理，调用点不手写 `/api/...` 与 method 字面量）。域 `api.ts` 的响应类型 alias 自生成物、禁手写接口镜像、禁逐字段 mapper；请求入参若含浏览器 `File` 或页面自己的必填/表单约束，用页面级命令模型（`pages/*/types.ts`）并由 `api.ts` 适配成 JSON 或 FormData，不通过 `Omit` 改写契约请求类型；只有文件上传接口用 `multipart/form-data`，其余请求体一律 JSON。细节查对应栈 `coding-style` 的「就近 API」节。

## ESLint 质量基线（前端必配）

基线与依赖清单以脚手架 assets 为准，不再只配注释门与设计红线：

- 完整 flat config 照抄 `assets/react/eslint.config.js`（React）或 `assets/vue/eslint.config.js`（Vue）；devDependencies 必须装齐该文件 import 的插件包（清单见 `react.md` / `vue.md` 的 devDependencies 关键件）。
- 必配能力块：严格类型感知（`typescript-eslint` strictTypeChecked）、分层边界（`eslint-plugin-boundaries` + `import/no-cycle` + `max-params`）、请求与 Query 纪律（no-restricted-imports / no-restricted-syntax）、复杂度阈值（complexity 15 / max-depth 4 / max-statements 40 / max-lines-per-function 150）、命名（`check-file`）、坏味道与重复（`sonarjs`）、现代 JS 写法（`unicorn` 非争议）、正则（`regexp`）、导入排序（`simple-import-sort`）、安全（`no-unsanitized`）、Tailwind 类名（`better-tailwindcss`，`entryPoint` 指向项目样式入口）、注释门与 eslint-disable 说明门（`jsdoc` + `eslint-comments`）、测试（`vitest` / `testing-library` / `jest-dom`）、React 专属（`react` / `react-hooks` / `react-refresh` / `react-you-might-not-need-an-effect` / `jsx-a11y`）或 Vue 专属（`eslint-plugin-vue`）。
- 设计红线 `eslint.design-rules.mjs` 导出的规则数组必须与上述架构规则合并进同一配置块（flat config 同规则后写覆盖先写）。
- 接入完成判据：`pnpm lint` 零错、`pnpm format:check` 零差异；首轮命中的存量代码当轮改造，项目级豁免逐条写 `-- 理由`。

## 格式基线

照抄即用，全仓唯一一份，子目录不另立：

完整文件：[`assets/frontend/prettier.config.mjs`](../assets/frontend/prettier.config.mjs)。

## 设计系统接线

前端部件必做。先确认 `ui:ui` 可用；不可用就停下，提示用户在项目 `.claude/settings.json` 启用 `ui` 插件后重跑，不静默跳过。加载 `ui:ui`，按其「接入设计令牌（四步）」落根 `design-tokens.json` 与拷贝脚本，生成 `src/styles/generated/`；令牌值来自预设卡、参考板或既有 `DESIGN.md`，只写进 `design-tokens.json`。预设卡只提供视觉值；产品版式与密度按 DESIGN.md 的版式骨架落 `layout` / `density` 组，不从营销卡的 Layout 继承。DESIGN.md 不复制值；再按其「设计红线」落 `eslint.design-rules.mjs` 并接入 `eslint.config.js`。全程只落骨架与必配基础组件，不写业务代码。

- shadcn/ui 项目：`components.json` 的 `aliases.ui` / `aliases.utils` 必须解析到真实组件目录与 `cn()` 文件（单应用 `@/components/ui` / `@/lib/utils`；workspace 共享 UI 包用 `@<pkg>/components/ui` / `@<pkg>/lib/utils`，并在 tsconfig `paths` 或包 `exports` 暴露子路径）。在应用根跑 `pnpm dlx shadcn@latest info --json` 对账：`components` 非空且 `resolvedPaths.ui` 指向组件目录才算接好；`components: []` 或路径错位先修 aliases，再跑 `add`。
- shadcn/ui 的设计系统组件规则按 `ui:ui`「设计红线」节接 `@shadcn/lint`（应用侧 / 组件库侧两套档位），在同一个 `eslint.config.js` 声明（不同规则块并行，不与手写颜色正则重复）；原生组件的 token 别名与 `cn` 边界也按该节处理。

## 版本迁移

基线见 [react.md](react.md) / [vue.md](vue.md) / [vanilla.md](vanilla.md)。版本漂移按目标迁移，每项迁移单独提交，不与业务改动混在一起。

### 设计系统与工程配置

- 设计系统（必补）：按 `ui:ui` 的「存量迁移」落设计令牌与设计红线。
  - 设计令牌：根 `design-tokens.json` + 脚本 + 生成物 + tokens:check。
  - 设计红线：`eslint.design-rules.mjs` 接入 eslint。
  - 存量违规按「改到即迁」处理，不为存量一次性开 eslint-disable。
  - 规则命中即 Gate2 红。
- 配置唯一性：同目录同时存在 `.prettierrc` 与 `prettier.config.mjs` 时，`.prettierrc` 优先、Tailwind 插件静默失效。
  - 确认后删 `.prettierrc`，Gate2 加 `pnpm format:check`。

### 框架版本、Tailwind 4 与注释门

- Node 20 → 24：`engines.node >= 24`、CI/builder `node:24-alpine`、pnpm `12`。
- 构建 / 语言：Vite `8`（React 用 `@vitejs/plugin-react` 6，Vue 用 `@vitejs/plugin-vue` 6）。
  - TypeScript `6`、ESLint `10` + `@eslint/js` 10 + typescript-eslint `8.72`。
- React：React `19.3` + react-router `8`。
- Vue：Vue `3.5` + vue-router `5` + pinia `4` + element-plus `2.14`。
- Tailwind 3 → 4：加 `@tailwindcss/vite` 并在 vite 插件接入。
  - CSS 入口改 `@import "tailwindcss"` + `@theme inline`。
  - 删 `tailwind.config.js` / `postcss.config.js`。
  - `components.json` 的 `tailwind.config` 置空。
  - `tailwindcss-animate` 换 `tw-animate-css`。
- 注释门（必补）：缺 `eslint-plugin-jsdoc` 时按前端三份 standard 补齐。
  - 依赖 `eslint-plugin-jsdoc` 65.4.4。
  - flat `flat/recommended-typescript`。
  - `require-jsdoc` / `require-description` 规则；props 语义写类型字段，其他参数标签按需写。
  - 补齐后 `pnpm lint` 零错。
- 冒烟：`pnpm install` → `pnpm type-check` → `pnpm lint` → `pnpm test` 空跑 → `pnpm build`。

## 前端专属红线

- 设计约束只写文档不落机器可查载体：设计令牌值只在根 `design-tokens.json` 与生成物里，生成物禁手改，禁只写在 DESIGN.md 或手写进 CSS；存量项目对账时必须迁到根 `design-tokens.json`。可机器判定的设计约束必须进项目 `eslint.design-rules.mjs`，Gate2 强制。
- shadcn/ui 项目禁用未对账的 `components.json`：aliases 必须能被 `shadcn info --json` 解析到已装组件与真实组件目录，否则 `add` 会写错路径。
- 注释门必开：`eslint-plugin-jsdoc` 65.4.4，`require-jsdoc` / `require-description`；props 语义写类型字段；违规即 Gate2 红，不放宽整族。
