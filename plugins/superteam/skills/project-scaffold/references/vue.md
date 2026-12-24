# Vue 前端初始化标准

> superteam:project-scaffold 的前端部件 reference（Vue 形态；React 形态见 [react.md](react.md)）。只定栈与配置清单；组件写法/组合式 API/目录组织查 `vue:vue-coding-style`（目录骨架细节查 `vue:vue-coding-style`「目录与落位」节）。

## 版本基线

| 项 | 版本 | 说明 |
| --- | --- | --- |
| Node | ≥ 24（LTS） | engines 声明钉住 |
| 包管理 | pnpm | lockfile 进 git |
| 构建 | Vite 8 + `@vitejs/plugin-vue`（6.x） | |
| Vue | 3.5.x | 组合式 API 基线 |
| 路由 | vue-router 5 | |
| 状态 | pinia 4 | 客户端状态（UI 状态）；服务端状态走 `@tanstack/vue-query` |
| 数据请求 | `@tanstack/vue-query` 5.x | 服务端状态统一走 Query；默认策略集中 `src/api/query-client.ts` |
| UI 库 | element-plus + `@element-plus/icons-vue` | 默认组件库；日期依赖自带 dayjs |
| 样式 | Tailwind CSS 4 + `@tailwindcss/vite` | 原子样式；v4 零配置（CSS 入口 `@import "tailwindcss"`） |
| TypeScript | 6.x | `vue-tsc --noEmit` 类型检查 |
| Lint/格式 | eslint 10（flat）+ `eslint-plugin-vue` + typescript-eslint + prettier | 格式归 prettier，eslint 用 eslint-config-prettier 让路 |
| 测试 | vitest 5 + `@vue/test-utils` + jsdom | |

## package.json 骨架要点

- `"type": "module"`、`"private": true`、`engines.node >= 24`。
- scripts 十一枚（缺一不可）：

```json
{
  "dev": "vite",
  "build": "vite build",
  "preview": "vite preview",
  "type-check": "vue-tsc --noEmit",
  "lint": "eslint .",
  "lint:fix": "eslint . --fix",
  "format": "prettier --write .",
  "format:check": "prettier --check .",
  "tokens:generate": "node scripts/design-tokens.mjs generate --tokens design-tokens.json --out src/styles/generated",
  "tokens:check": "node scripts/design-tokens.mjs check --tokens design-tokens.json --out src/styles/generated",
  "test": "vitest run"
}
```

- devDependencies 关键件：`@eslint/js` + `eslint-plugin-vue` + `typescript-eslint` + `eslint-plugin-jsdoc`（65.4.4，注释门）+ `globals` + `eslint-config-prettier` + 架构与数据纪律 lint（`eslint-plugin-boundaries` / `eslint-plugin-import` / `eslint-import-resolver-typescript` / `@tanstack/eslint-plugin-query` / `@vitest/eslint-plugin` / `eslint-plugin-testing-library` / `@eslint-community/eslint-plugin-eslint-comments` + `eslint-plugin-regexp` + `eslint-plugin-check-file` + `eslint-plugin-sonarjs` + `eslint-plugin-unicorn` + `eslint-plugin-simple-import-sort` + `eslint-plugin-better-tailwindcss`）+ `prettier` + `prettier-plugin-tailwindcss` + `@types/node` + 测试三件（`vitest` / `@vue/test-utils` / `jsdom`）。

## 工程配置清单

### UI 组件库选型（必问，禁手搓）

- 初始化必须问清用哪个组件库，用户未确定 → 默认 element-plus，已确定 Naive UI / Ant Design Vue / 自有库 → 按用户选择。
- 禁止手搓基础组件：按钮、输入框、下拉、弹窗、表格、Toast、日期选择等，不允许用裸 `div` + CSS 自行拼一套。库缺的组件先用库内基础件组合，仍缺再自研并记录理由。
- shadcn/ui 仅 React；Vue 侧 shadcn-vue 是社区移植，用户明确要 shadcn 风格时再评估引入，默认仍用 element-plus。组件库只选一套。
- element-plus：按需自动导入（`unplugin-auto-import` + `unplugin-vue-components`）；图标用 `@element-plus/icons-vue`；日期用自带 dayjs。

### 工程配置

完整 `tsconfig.json` / `vite.config.ts` / `.dockerignore` 见 `assets/vue/`。

- `vite.config.ts`：vue 插件 + tailwindcss 插件（`@tailwindcss/vite`）+ `@` alias（`src/`）+ dev 代理（`/api` → 后端，端口对齐后端 SERVER_PORT）。
- element-plus 按需自动导入：`unplugin-auto-import` + `unplugin-vue-components`（`ElementPlusResolver`），模板组件/ElMessage 等 API 免手动 import，样式随组件按需注入。
- Tailwind 4：CSS 入口一行 `@import "tailwindcss";` 即生效；与 element-plus 共存注意样式优先级（冲突时 `@layer` 归位，不全局覆盖组件库类）。
- 设计令牌（必配）：根 `design-tokens.json` 是唯一真相；按 `ui:ui` 拷 `scripts/design-tokens.mjs`、生成 `src/styles/generated/`（CSS 主题变量 + TS 常量）；组件只用语义类，值不从 Markdown 手抄。
- 设计红线（必配）：按 `ui:ui` 落 `eslint.design-rules.mjs` 并在 `eslint.config.js` 引入；Vue 模板选择器按 `eslint-plugin-vue` AST 适配，禁非选定组件库、禁令牌外色值、禁原生弹窗、禁整页跳转、图标只走项目图标层。
- 通用技术红线（Snowflake ID 等）由 `nexusops-plugins lint --stack vue` 兜底，与项目 eslint 并行。
- `tsconfig.json`：strict + paths alias 与 vite 一致；类型检查用 `vue-tsc`（认识 .vue 单文件）。
- prettier：只留 `prettier.config.mjs`（不用 `.prettierrc`：strict JSON 写不了注释，调参理由无处记；同目录存在 `.prettierrc` 时它优先，Tailwind 插件静默失效），`.prettierignore` 排 dist；Gate2 跑 `pnpm format:check`。
- `eslint.config.js`（flat）：完整基线照抄 `assets/vue/eslint.config.js`（含类型感知、分层边界、Query 纪律、Vitest / Testing Library、eslint-disable 说明门），格式规则交给 `eslint-config-prettier` 关闭。
- 注释门（必配）：`eslint-plugin-jsdoc` 65.4.4（`flat/recommended-typescript`）+ `require-jsdoc` / `require-description`，导出函数 / composable / 组件 / 类必须有 JSDoc 与描述；TS 类型走签名，props 语义写类型字段，其他参数标签按需写；JSDoc 不写 `{type}`；块标签前空一行；`pnpm lint`（Gate2）强制，违规即红。
- `index.html` + `public/` + `src/` 起步（main.ts / App.vue / router 入口 / stores / 全局 CSS 入口）。
- `.gitignore`：node_modules / dist / *.local / auto-imports.d.ts、components.d.ts（unplugin 生成物）。

### 契约生成接线（带 OpenAPI 后端的全栈项目必配；纯前端跳过）

链路口径与脚本见 [frontend-shared.md](frontend-shared.md) 的「契约生成接线」；消费纪律查 `vue:vue-coding-style`「就近 API」节。

格式基线（照抄即用，全仓唯一一份）见 [frontend-shared.md](frontend-shared.md) 的「格式基线」。

Lint 基线（flat config，照抄即用）：

完整文件：[`assets/vue/eslint.config.js`](../assets/vue/eslint.config.js)。

## 目录骨架

初始化必须落出页面目录 + 顶层共享层（细节与命名查 `vue:vue-coding-style`「目录与落位」节）：

- 页面 → `src/views/<domain>/<Name>.vue`（文件名与导出组件名不加 `Page` 后缀），同目录 `index.ts` 只 re-export 页面入口；页面私有 UI 组件进 `components/`、弹窗进 `dialogs/`、composables 进 `composables/use-*.ts`、请求/类型/校验/模型/key 放页面根（`api.ts` / `types.ts` / `schema.ts` / `model.ts` / `query-keys.ts`）。
- 跨域共享 → 顶层 `src/components/`（共享 UI）、`src/api/`（纯请求平铺 `<domain>.ts` + `query-keys.ts`）、`src/composables/`（共享 composable `use-*.ts`，只导出 `useXxx`）、`src/lib/`（非 UI 基础设施）；`api/` 不依赖 Vue / 状态库。
- 页面内部互引用相对路径，禁引用自身 `index.ts`；`router` 只从 `views/<domain>/index.ts` 导入页面入口。
- 每个页面根只放入口、`index.ts` 与非 UI 契约文件；共享层禁引用 `views/`，页面域之间禁止互引。
- 禁建 `src/features/`（不是本项目标准）；Vue 文件路由框架（Nuxt）沿用其 `pages/`，不另建 `views/`。
- 初始化边界：只落应用壳/欢迎页与空页面目录，不建业务页面/业务组件/业务接口，业务页面由需求开发按上述落位规则新增。

## 测试基建

- vitest + jsdom 环境 + `@vue/test-utils`（mount/shallowMount）；跨页集成/路由/API 测试放 `tests/`，页面私有单测与源码同目录 `<Name>.spec.ts` / `use-<name>.spec.ts`。
- 共享 mock handlers / fixtures 统一 `tests/mocks/`，页面级测试 import 复用或覆盖单点，不在页面测试复制全局 mock；页面文案集中 `messages.ts` 导出 Key-Value 对象。

## 分层边界与架构机器门（eslint 基线已内置）

`vue:vue-coding-style`「目录与落位」的机器投影全部在 `assets/vue/eslint.config.js` 里，无需另行追加：

| 机器门 | 规则 | 挡住什么 |
| --- | --- | --- |
| 分层边界 | `eslint-plugin-boundaries` + `eslint-import-resolver-typescript` | 共享层引 views、页面域互引（含相对路径）、router 引页面内部文件（仅允许 `index.ts`） |
| 循环依赖 / 参数上限 | `import/no-cycle` + `max-params: 4` | 循环引用、参数 >4（收拢参数对象） |
| 请求与 Query 纪律 | `no-restricted-imports` + `no-restricted-syntax` | 请求离开 `api/`、`useQuery` 离开 composables 层、`queryKey` 内联数组、默认策略改在 `query-client.ts` 之外、页面出口 `export *` / 本地声明 |
| 类型感知 | `typescript-eslint` `strictTypeChecked`（`.ts` 文件；`ignoreArrowShorthand`、模板允许数字） | 浮空 / 误用 Promise、废弃 API、多余条件、严格类型检查 |
| 代码质量 | 核心复杂度阈值（complexity 15 / max-depth 4 / max-statements 40 / max-lines-per-function 150）+ `eslint-plugin-check-file` 命名 + `eslint-plugin-regexp` + `eslint-plugin-sonarjs` + `eslint-plugin-unicorn`（非争议）+ `eslint-plugin-simple-import-sort` + `eslint-plugin-better-tailwindcss` | 复杂 / 超长函数、命名与页面出口违规、正则回溯、坏味道重复、现代写法、导入排序、Tailwind 类名冲突 / 未知 / 废弃 |

- 目录与 Nuxt `pages/` 等路由约定不一致时改 `boundaries/elements` 的 pattern，方向语义不变。
- 违规修复：跨域互引 / 共享层引页面 → 提顶层共享或按消费者拆分；页面引用 `@/views/*` → 改相对路径（仅 router 走 `index.ts`）；参数 >4 → 收拢参数对象；环 → 拆下沉公共依赖；默认策略确需覆盖 → 该行写 `eslint-disable-next-line` + `-- 理由`。
- 配置落好后无新增命令，Gate2 `pnpm lint` 一并跑、零错才算过；项目已有配置以项目为准。

## 对账扫描面

- 读 `package.json` 的依赖、scripts 与配置文件存在性。
- 读 `design-tokens.json`、`scripts/design-tokens.mjs`、`src/styles/generated/` 与 `eslint.design-rules.mjs`，核对 prettier 配置唯一。
- 核对注释门：`eslint-plugin-jsdoc` 是否已接、`pnpm lint` 是否强制。
- 契约生成接线与格式基线读 [frontend-shared.md](frontend-shared.md)。

## 冒烟验证

`pnpm dev` 打开页面；对账复验加 `pnpm test` 空跑。完整迁移冒烟见 [frontend-shared.md](frontend-shared.md)「版本迁移」。

## 专属红线

- UI 库未定默认 element-plus，禁手搓。
- 注释门 `eslint-plugin-jsdoc` 必开，违规即 Gate2 红。
- 设计约束按 [frontend-shared.md](frontend-shared.md)「前端专属红线」执行。

## Checklist

- [ ] Node ≥24 + pnpm + Vite 8 + Vue 3.5 + vue-router 5 + pinia 4 + TS 6 + element-plus + Tailwind 4，版本对表无漂移。
- [ ] UI 组件库已确认：未确定用 element-plus，已定其他按用户；无手搓基础组件；只选一套。
- [ ] scripts 齐（type-check 用 vue-tsc / lint / format / format:check / tokens:generate / tokens:check / test 在列）。
- [ ] eslint flat（vue 插件）+ prettier（prettier.config.mjs，无 `.prettierrc`）+ tsconfig strict + alias 前后端一致；`pnpm format:check` 零差异。
- [ ] eslint 质量基线接齐：按 `assets/vue/eslint.config.js` 装齐全部插件（boundaries / strictTypeChecked / query / vue / sonarjs / unicorn / regexp / check-file / simple-import-sort / better-tailwindcss + 复杂度和命名规则），`pnpm lint` 零错。
- [ ] 注释门落：`eslint-plugin-jsdoc` 已配，导出函数 / composable / 组件 / 类 JSDoc 完整，`pnpm lint` 零错。
- [ ] element-plus 经 unplugin 按需自动导入配置好。
- [ ] Tailwind 4 经 vite 插件接入，CSS 入口 `@import "tailwindcss"`。
- [ ] 设计令牌：根 `design-tokens.json` 存在，`scripts/design-tokens.mjs` 已拷，`src/styles/generated/` 已生成且 `pnpm tokens:check` 零漂移；DESIGN.md 无令牌值副本。
- [ ] 设计红线：`eslint.design-rules.mjs` 已落并接入；禁非选定组件库 / 令牌外色值 / 原生弹窗 / 整页跳转 / 直引图标库零命中。
- [ ] vitest + @vue/test-utils + jsdom 配好，`pnpm test` 空跑绿。
- [ ] 契约生成接线（全栈项目）：`scripts/gen-api-endpoints.mjs` 已从 `assets/frontend/` 复制，`openapi:gen` 出 `src/api/schema.gen.ts` 与 `src/api/endpoints.gen.ts` 且契约过期门绿。
- [ ] `pnpm dev` 起得来、代理到后端 health 可通。

## 陷阱清单

> 前端编码方法论（views/ 页面目录、组合式 API、状态管理、就近 API、分批编码 + Gate）加载 `vue:vue-coding-style`。

### 组件库

#### 禁止手搓基础组件

- 反例：裸 `<div>` + CSS 拼按钮/输入框/下拉/弹窗/表格/Toast/日期选择
- 正例：用项目既有组件库；未确定选 element-plus，库缺组件先用库内基础件组合，仍缺再自研并注释记录理由
- 手搓控件缺可访问性与焦点管理，组件库只选一套（shadcn/ui 仅 React，Vue 不套用）

### 响应性系统

#### props 解构响应性看 Vue 版本

- 反例：低版本项目直接 `const { title } = defineProps<{ title: string }>()` 然后当响应式用
- 正例：Vue 3.5+ 同态解构被编译器支持（可解构）；低版本一律 `props.title` 访问，先 Grep 项目 package.json 确认版本
- 低版本解构即丢响应性，watch/computed 不追踪

### Element Plus（项目用 EP 时适用）

> EP 无官方 CLI/MCP 知识快照（react 栈对照 antd 插件），API 写不准时查官方文档站，别凭记忆造 props。

#### 按需导入走 unplugin，样式随组件

- 反例：全量 `import 'element-plus/dist/index.css'` + 全量注册（按需项目）
- 正例：`unplugin-vue-components` + `ElementPlusResolver`（样式自动随组件导入），指令类（`v-loading`）补 `unplugin-auto-import`；按项目既有配置 Grep 确认
- 全量与按需样式混用主题定制失效；指令样式不在组件解析器范围

#### ElMessage 等反馈组件与 App 上下文

- 反例：在要 i18n/主题上下文的场景裸调 `ElMessage`，却期望走全局配置
- 正例：全局配置经 `app.use(ElementPlus, { locale })` 或 `ElConfigProvider`；需全局态（暗色等）时确认样式 css-vars 已全局引入
- 命令式挂 body，不继承组件树上下文

#### 暗色模式走 css-vars，禁反向硬编码

- 反例：暗色适配写死 `background: #141414` 盖 `.el-` 组件
- 正例：引入 `element-plus/theme-chalk/dark/css-vars.css` + `html.dark` 切换；自定义色对齐 EP css vars（`--el-color-primary` 等）覆盖
- EP 组件全走 `--el-*` 变量链，硬编码不跟随

#### `.el-` 样式定制用 css vars 与 :deep()

- 反例：`.el-table .el-table__row { padding: 8px !important }` 暴力覆盖（scoped 外或 `!important` 滥用）
- 正例：scoped 内 `:deep(.el-table__row)` 或 EP 暴露的 css var/`--el-table-*`；跨组件主题定制集中到样式层
- `!important` 暴力覆盖升级即碎

#### 日期选择器 value-format

- 反例：拿 `el-date-picker` 的值直接当 Date 用（默认是 Date 对象），或提交时格式与后端约定不符
- 正例：显式 `value-format="YYYY-MM-DD HH:mm:ss"`（对齐后端契约），Grep 项目既有格式约定
- 默认 Date 对象，序列化随时区漂移

### 数据精度

#### Snowflake ID 禁 `Number()`

- 反例：`Number(id)` / `parseInt(id)`（19 位丢精度）
- 正例：id 类型 `string | number`，直接当字符串用（后端 Long 已 String 序列化）
- lint 本 `ts-snowflake-number`（ts 栈跨框架规则，ERROR 拦截档，`--stack vue` 自动并入）

### 测试

- Vitest + jsdom 29 环境 import 经 esbuild 转换的模块报 TextEncoder invariant 崩溃，通用坑，react 栈同源（两栈底稿同条）
  - 报错原文：`Invariant violation: "new TextEncoder().encode("") instanceof Uint8Array" is incorrectly false`
  - 修复：`tests/setup.ts` 用 Node 原生 `TextEncoder`/`TextDecoder` 覆盖 jsdom 注入版
- 组件断言走 `wrapper.vm` 暴露的顶层绑定与 `emitted()`，禁摸 `wrapper.vm.$.setupState`（非公开契约，升级即碎）
- 测试方法论展开见 `vue:vue-test`
