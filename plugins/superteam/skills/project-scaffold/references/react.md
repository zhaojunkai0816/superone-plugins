# React 前端初始化标准

> superteam:project-scaffold 的前端部件 reference（React 形态；Vue 形态见 [vue.md](vue.md)）。只定栈与配置清单；组件写法/目录组织查 `react:react-coding-style`「目录组织」节。

## 版本基线

| 项 | 版本 | 说明 |
| --- | --- | --- |
| Node | ≥ 24（LTS） | engines 声明钉住 |
| 包管理 | pnpm | lockfile 进 git |
| 构建 | Vite 8 + `@vitejs/plugin-react`（6.x） | |
| React | 19 + react-dom | |
| 路由 | react-router 8 | |
| 数据请求 | `@tanstack/react-query` 5.x | 服务端状态统一走 Query；默认策略集中 `src/api/query-client.ts` |
| UI 库 | shadcn/ui（未确定时默认）/ antd 6（用户指定） | 禁止手搓基础组件；两套不混用 |
| 样式 | Tailwind CSS 4 + `@tailwindcss/vite` | 原子样式；v4 零配置（CSS 入口 `@import "tailwindcss"`） |
| TypeScript | 6.x | `tsc --noEmit` 只做类型检查 |
| Lint/格式 | eslint 10（flat）+ typescript-eslint + prettier | 格式归 prettier，eslint 用 eslint-config-prettier 让路 |
| 测试 | vitest 5 + @testing-library/react + jsdom | |

## package.json 骨架要点

- `"type": "module"`、`"private": true`、`engines.node >= 24`。
- scripts（缺一不可）：

```json
{
  "dev": "vite",
  "build": "vite build",
  "preview": "vite preview",
  "type-check": "tsc --noEmit",
  "lint": "eslint .",
  "lint:fix": "eslint . --fix",
  "format": "prettier --write .",
  "format:check": "prettier --check .",
  "tokens:generate": "node scripts/design-tokens.mjs generate --tokens design-tokens.json --out src/styles/generated",
  "tokens:check": "node scripts/design-tokens.mjs check --tokens design-tokens.json --out src/styles/generated",
  "test": "vitest run"
}
```

- devDependencies 关键件：
  - `@eslint/js` + `typescript-eslint` + `eslint-plugin-react` + `eslint-plugin-react-hooks` + `eslint-plugin-react-refresh` + `eslint-plugin-jsdoc`（65.4.4，注释门）+ `globals` + `eslint-config-prettier`。
  - 架构与数据纪律 lint：`eslint-plugin-boundaries` + `eslint-plugin-import` + `eslint-import-resolver-typescript` + `@tanstack/eslint-plugin-query` + `eslint-plugin-jsx-a11y` + `@vitest/eslint-plugin` + `eslint-plugin-testing-library` + `@eslint-community/eslint-plugin-eslint-comments`。
  - 代码质量 lint：`eslint-plugin-react-you-might-not-need-an-effect` + `eslint-plugin-regexp` + `eslint-plugin-check-file` + `eslint-plugin-sonarjs` + `eslint-plugin-unicorn` + `eslint-plugin-jest-dom` + `eslint-plugin-no-unsanitized` + `eslint-plugin-simple-import-sort` + `eslint-plugin-better-tailwindcss` + `@shadcn/lint`（shadcn/ui 项目，设计系统组件规则）。
  - `prettier` + `prettier-plugin-tailwindcss` + `@types/node` + `@types/react` + `@types/react-dom` + 测试三件（`vitest` / `@testing-library/react` / `jsdom`）。

## 工程配置清单

### UI 组件库选型（必问，禁手搓）

- 初始化必须问清用哪个组件库，用户未确定 → 默认 shadcn/ui，已确定 antd / MUI / 自有库 → 按用户选择，不自作主张替换。
- 禁止手搓基础组件：按钮、输入框、下拉、弹窗、表格、Toast、日期选择等，不允许用裸 `div` + CSS 自行拼一套。库缺的组件先用 Radix primitives 组合，仍缺再自研，并在代码注释记录理由。
- shadcn/ui（源码级组件，不是依赖包）：在应用根（monorepo 在应用目录）跑 `pnpm dlx shadcn@latest init` 生成 `components.json`，`pnpm dlx shadcn@latest add <component>` 按需加入；代码落 `src/components/ui/`，允许按项目需要修改（这是它的设计，不视为改上游）。
- shadcn/ui 配置对账：`components.json` 的 `aliases.ui` 指组件目录、`aliases.utils` 指 `cn()` 文件（单应用 `@/components/ui` / `@/lib/utils`）；pnpm workspace 共享 UI 包落 `packages/ui/src/components/ui/`，aliases 用包名子路径（`@<pkg>/components/ui` / `@<pkg>/lib/utils`）并在 tsconfig `paths` 或包 `exports` 暴露子路径。新增组件前先在应用根跑 `pnpm dlx shadcn@latest info --json` 对账：`components` 非空且 `resolvedPaths.ui` 指向真实组件目录；`components: []` 或路径错位先修 aliases，再跑 `add`。
- shadcn add 生成物落地：原生组件按 shadcn 默认 token 名写类，与项目语义 token 词表不一致时按 `ui:ui`「shadcn 原生组件 token 词表」处理（推荐主题 `@theme inline` 别名映射）；`cn` 统一走 `cn` 包 + 用 `cn/config` 的 `createCn` 注册项目刻度的本地包装（通过 tsconfig paths / Vite alias 把裸 `cn` 指过去），不直接调未注册刻度的默认 `cn`；Radix 统一从 `radix-ui` 包导入；add 后再跑 `shadcn info --json` 与 `@shadcn/lint` 的 `no-raw-colors` 验证未声明 token。
- shadcn/ui 前置：Tailwind 4 + `@` alias + `cn()`（`clsx` + `tailwind-merge`）；图标用 `lucide-react`。组件库只选一套，不与另一套混用。
- antd 形态：日期用自带 dayjs（不引 moment）；Tailwind preflight 与 antd 样式冲突时用 `@layer` 归位，不全局覆盖 antd 类。

### 工程配置

完整 `tsconfig.json` / `vite.config.ts` / `.dockerignore` 见 `assets/react/`。

- `vite.config.ts`：react 插件 + tailwindcss 插件（`@tailwindcss/vite`）+ `@` alias（`src/`）+ dev 代理（`/api` → 后端，端口对齐后端 SERVER_PORT）。
- Tailwind 4：CSS 入口一行 `@import "tailwindcss";` 即生效；与 antd 共存注意样式优先级（antd 的组件样式与 preflight 冲突时用 `@layer` 归位，不全局覆盖 antd 类）。
- 设计令牌（必配）：根 `design-tokens.json` 是唯一真相；按 `ui:ui` 拷 `scripts/design-tokens.mjs`、生成 `src/styles/generated/`（CSS 主题变量 + TS 常量）；组件只用语义类（`bg-primary` / `text-ink` / `border-line` / `font-body` / `text-body`），值不从 Markdown 手抄。
- 设计红线（必配）：按 `ui:ui` 落 `eslint.design-rules.mjs` 并在 `eslint.config.js` 引入（shadcn/ui 项目同时接 `@shadcn/lint`，组件使用规则档位见 `ui:ui`「设计红线」节），禁非选定组件库、禁令牌外色值、禁原生弹窗、禁整页跳转、图标只走项目图标层；`pnpm lint`（Gate2）强制。
- 通用技术红线（Snowflake ID 等）由 `nexusops-plugins lint --stack react` 兜底，与项目 eslint 并行。
- `project.yaml` 的 `nexusops.rules.css_prefix`（团队共享入库，读取用 `nexusops-plugins config rules.css_prefix`）配 `css_prefix: <命名空间>`，scoped css 类前缀，lint R07 B 档校验，缺失即拦。
- `tsconfig.json`：strict、`jsx: react-jsx`、paths alias 与 vite 一致。
- prettier：只留 `prettier.config.mjs`（不用 `.prettierrc`：strict JSON 写不了注释，调参理由无处记；同目录存在 `.prettierrc` 时它优先于 `prettier.config.mjs`，Tailwind 插件会静默失效），`.prettierignore` 排 dist；Gate2 跑 `pnpm format:check`。
- `eslint.config.js`（flat）：完整基线照抄 `assets/react/eslint.config.js`（含类型感知、分层边界、Query 纪律、a11y、Vitest / Testing Library、eslint-disable 说明门），格式规则交给 `eslint-config-prettier` 关闭。
- 注释门（必配）：`eslint-plugin-jsdoc` 65.4.4（`flat/recommended-typescript`）+ `require-jsdoc` / `require-description`，导出函数 / hook / 组件 / 类必须有 JSDoc 与描述；TS 类型走签名，props 语义写类型字段，其他参数标签按需写；JSDoc 不写 `{type}`；块标签前空一行；`pnpm lint`（Gate2）强制，违规即红。
- `index.html` + `public/` + `src/`（main.tsx / App.tsx / 路由入口 + 全局 CSS 入口）。
- `.gitignore`：node_modules / dist / *.local。

### 契约生成接线（带 OpenAPI 后端的全栈项目必配；纯前端跳过）

链路口径与脚本见 [frontend-shared.md](frontend-shared.md) 的「契约生成接线」；消费纪律查 `react:react-coding-style`「就近 API」节。

格式基线（照抄即用，全仓唯一一份）见 [frontend-shared.md](frontend-shared.md) 的「格式基线」。

Lint 基线（flat config，照抄即用）：

完整文件：[`assets/react/eslint.config.js`](../assets/react/eslint.config.js)。

## 目录骨架

初始化必须落出页面目录 + 顶层共享层（细节与命名查 `react:react-coding-style`「目录组织」节）：

- 页面 → `src/pages/<domain>/<Name>.tsx`（文件名与导出组件名不加 `Page` 后缀），同目录 `index.ts` 只 re-export 页面入口；页面私有 UI 组件进 `components/`、弹窗进 `dialogs/`、hooks 进 `hooks/use-*.ts`、请求/类型/校验/模型/key 放页面根（`api.ts` / `types.ts` / `schema.ts` / `model.ts` / `query-keys.ts`）。
- 跨域共享 → 顶层 `src/components/`（共享 UI）、`src/api/`（纯请求平铺 `<domain>.ts` + `query-keys.ts`）、`src/hooks/`（共享 hook `use-*.ts`，只放 hook）、`src/lib/`（非 React 基础设施）；`api/` 不依赖 React / React Query。
- 页面内部互引用相对路径，禁引用自身 `index.ts`；`router` 只从 `pages/<domain>/index.ts` 导入页面入口。
- shadcn/ui 组件落 `src/components/ui/`（单应用）或共享 UI 包 `packages/ui/src/components/ui/`（workspace，应用经包名导入），CLI add 生成，不手写基础控件；业务组合组件放 `src/components/business/`。
- 每个页面根只放入口、`index.ts` 与非 UI 契约文件；共享层禁引用 `pages/`，页面域之间禁止互引。
- 禁建 `src/features/`（不是本项目标准）；文件路由框架（Umi `src/pages/`、Next `app/`）沿用其路由目录，不另建并行体系。
- 初始化边界：只落应用壳/欢迎页与空页面目录，不建业务页面/业务组件/业务接口，业务页面由需求开发按上述落位规则新增。

## 测试基建

- vitest + jsdom 环境 + `@testing-library/jest-dom`（setup 文件引入）；跨页集成/路由/API 测试放 `tests/`，页面私有单测与源码同目录 `<Name>.test.tsx` / `use-<name>.test.ts`。
- 共享 MSW handlers / fixtures 统一 `tests/mocks/`，页面级测试 import 复用或 `server.use()` 覆盖单点，不在页面测试复制全局 mock；页面文案集中 `messages.ts` 导出 Key-Value 对象。

## 分层边界与架构机器门（eslint 基线已内置）

`react:react-coding-style` 目录组织的机器投影全部在 `assets/react/eslint.config.js` 里，无需另行追加：

| 机器门 | 规则 | 挡住什么 |
| --- | --- | --- |
| 分层边界 | `eslint-plugin-boundaries` + `eslint-import-resolver-typescript` | 共享层引 pages、页面域互引（含相对路径）、router 引页面内部文件（仅允许 `index.ts`） |
| 循环依赖 / 参数上限 | `import/no-cycle` + `max-params: 4` | 循环引用、参数 >4（收拢参数对象） |
| 请求与 Query 纪律 | `no-restricted-imports` + `no-restricted-syntax` | 请求离开 `api/`、`useQuery` 离开 hooks 层、`queryKey` 内联数组、默认策略改在 `query-client.ts` 之外、页面出口 `export *` / 本地声明 |
| 类型感知 | `typescript-eslint` `strictTypeChecked`（`ignoreArrowShorthand`、模板允许数字） | 浮空 / 误用 Promise、废弃 API、多余条件、严格类型检查 |
| 代码质量 | 核心复杂度阈值（complexity 15 / max-depth 4 / max-statements 40 / max-lines-per-function 150）+ `eslint-plugin-check-file` 命名 + `eslint-plugin-regexp` + `eslint-plugin-react-you-might-not-need-an-effect` + `eslint-plugin-sonarjs` + `eslint-plugin-unicorn`（非争议）+ `eslint-plugin-jest-dom` + `eslint-plugin-no-unsanitized` + `eslint-plugin-simple-import-sort` + `eslint-plugin-better-tailwindcss` | 复杂 / 超长函数、命名与页面出口违规、正则回溯、useEffect 派生状态与事件模拟、坏味道重复、现代写法、测试断言质量、DOM XSS、导入排序、Tailwind 类名冲突 / 未知 / 废弃 |

- 目录与文件路由框架（Umi `src/pages/`、Next `app/`）不一致时改 `boundaries/elements` 的 pattern，方向语义不变。
- 违规修复：跨域互引 / 共享层引页面 → 提顶层共享或按消费者拆分；页面引用 `@/pages/*` → 改相对路径（仅 router 走 `index.ts`）；参数 >4 → 收拢参数对象；环 → 拆下沉公共依赖；默认策略确需覆盖 → 该行写 `eslint-disable-next-line` + `-- 理由`。
- 配置落好后无新增命令，Gate2 `pnpm lint` 一并跑、零错才算过；项目已有配置以项目为准。

## 变异测试（按需）

- 引擎：StrykerJS **10.1.1** + `@stryker-mutator/vitest-runner` **10.1.1**；Vitest 必须 >= 2。
- pnpm 严格依赖布局下，`stryker.config.json` 必须显式声明 `plugins`，否则 Stryker 报 `Cannot find TestRunner plugin "vitest"`。
- 只跑纯逻辑模块；展示组件、`.tsx` 渲染分支不跑。
- 配置与脚本从 `code-quality:mutation-testing` 的 `references/web-stryker.md` 与 `assets/` 拷贝；`pnpm test:mutation` 入口，报告落 `reports/mutation/` 并 gitignore。

```json
{
  "testRunner": "vitest",
  "plugins": ["@stryker-mutator/vitest-runner"],
  "mutate": ["src/{api,lib,utils,stores}/**/*.ts", "!**/*.test.ts"],
  "thresholds": { "high": 80, "low": 60, "break": 50 }
}
```

## 对账扫描面

- 读 `package.json` 的依赖、scripts 与配置文件存在性。
- 读 `design-tokens.json`、`scripts/design-tokens.mjs`、`src/styles/generated/` 与 `eslint.design-rules.mjs`，核对 prettier 配置唯一。
- 核对注释门：`eslint-plugin-jsdoc` 是否已接、`pnpm lint` 是否强制。
- 契约生成接线与格式基线读 [frontend-shared.md](frontend-shared.md)。

## 冒烟验证

`pnpm dev` 打开页面；对账复验加 `pnpm test` 空跑。完整迁移冒烟见 [frontend-shared.md](frontend-shared.md)「版本迁移」。

## 专属红线

- UI 库未定默认 shadcn/ui，禁手搓。
- 注释门 `eslint-plugin-jsdoc` 必开，违规即 Gate2 红。
- 设计约束按 [frontend-shared.md](frontend-shared.md)「前端专属红线」执行。

## Checklist

- [ ] Node ≥24 + pnpm + Vite 8 + React 19 + TS 6 + Tailwind 4，版本对表无漂移。
- [ ] UI 组件库已确认：未确定用 shadcn/ui，已定 antd/MUI 按用户；无手搓基础组件；两套不混用。
- [ ] scripts 齐（type-check / lint / format / format:check / tokens:generate / tokens:check / test 在列）。
- [ ] eslint flat + prettier（prettier.config.mjs，无 `.prettierrc`）+ tsconfig strict + alias 前后端一致；`pnpm format:check` 零差异。
- [ ] eslint 质量基线接齐：按 `assets/react/eslint.config.js` 装齐全部插件（boundaries / strictTypeChecked / query / sonarjs / unicorn / regexp / check-file / simple-import-sort / no-unsanitized / jest-dom / better-tailwindcss / react-you-might-not-need-an-effect + 复杂度和命名规则），`pnpm lint` 零错。
- [ ] 注释门落：`eslint-plugin-jsdoc` 已配，导出函数 / hook / 组件 / 类 JSDoc 完整，`pnpm lint` 零错。
- [ ] `eslint-plugin-react` 已配（recommended + jsx-runtime），`react/prop-types` 关闭。
- [ ] Tailwind 4 经 vite 插件接入，CSS 入口 `@import "tailwindcss"`。
- [ ] 设计令牌：根 `design-tokens.json` 存在，`scripts/design-tokens.mjs` 已拷，`src/styles/generated/` 已生成且 `pnpm tokens:check` 零漂移；DESIGN.md 无令牌值副本。
- [ ] 设计红线：`eslint.design-rules.mjs` 已落并接入 `eslint.config.js`；禁非选定组件库 / 令牌外色值 / 原生弹窗 / 整页跳转 / 直引图标库零命中。
- [ ] shadcn/ui 配置已对账：`pnpm dlx shadcn@latest info --json` 的 `components` 非空、`resolvedPaths.ui` 指向真实组件目录；workspace 共享包形态的 `ui` / `utils` aliases 与 tsconfig paths / exports 已配；`@shadcn/lint` 已按 `ui:ui` 接入。
- [ ] `project.yaml` 已配 `nexusops.rules.css_prefix`（随项目提交）。
- [ ] vitest + testing-library + jsdom 配好，`pnpm test` 空跑绿。
- [ ] 契约生成接线（全栈项目）：`scripts/gen-api-endpoints.mjs` 已从 `assets/frontend/` 复制，`openapi:gen` 出 `src/api/schema.gen.ts` 与 `src/api/endpoints.gen.ts` 且契约过期门绿。
- [ ] `pnpm dev` 起得来、代理到后端 health 可通。

## 陷阱清单

> 关联：前端编码方法论（pages/ 页面目录、复杂交互组件、状态管理、就近 API、分批编码 + Gate）加载 `react:react-coding-style`。

### 组件库

#### 禁止手搓基础组件

- 反例：裸 `<div>` + CSS 拼按钮/输入框/下拉/弹窗/表格/Toast/日期选择
- 正例：用项目既有组件库；**未确定 → shadcn/ui**（`pnpm dlx shadcn@latest add <component>`，源码落项目 UI 目录：单应用 `src/components/ui/`，workspace 共享包 `packages/ui/src/components/ui/`；新增前跑 `pnpm dlx shadcn@latest info --json` 确认 `components` 非空且 `resolvedPaths.ui` 指向该目录），库缺组件先用 Radix primitives 组合，仍缺再自研并注释记录理由
- **为什么**：手搓控件缺可访问性、键盘交互、焦点管理与样式一致性，维护成本远高于引入库；组件库只选一套，不与 antd/MUI 混用。

#### 禁原生浏览器弹窗

- 反例：`window.confirm('确定删除？')` / `alert()` / `prompt()`，包括未保存离开的 `beforeunload`/route guard 里用原生 confirm
- 正例：组件库确认弹窗：shadcn `AlertDialog`（`pnpm dlx shadcn@latest add alert-dialog`）/ antd `Modal.confirm`（经 `<App>` bridge）；确认按钮写具体动作（「删除笔记」非「确定」），破坏性操作配 danger 色，异步操作给按钮 loading + 防重复点击
- **为什么**：原生弹窗不受设计令牌控制（暗色/圆角/字体全脱节），按钮文案与焦点/键盘行为不可定制，是 UI 一致性最显眼的破口；它也不属于「组件库只选一套」的体系内控件。

### 样式 / Tailwind

#### 禁原生色阶与硬编码色值

- 反例：`bg-blue-500` / `text-[#fff]` / `style={{ color: '#1677ff' }}` / `.css` 里 `#xxxxxx`
- 正例：语义 token：`bg-primary` / `text-fg` / `border-line` / `rounded-lg`
- **为什么**：色值必须经 ConfigProvider 扩 antd seed，Tailwind 只负责 `var(--ant-*, 兜底)` 绑定。详见 `react:react-coding-style`。

#### 布局尺寸少硬编码 px,优先走 token(WARN 提醒档,不强制)

- 反例：`padding: 12px 16px` / `width: calc(100% - 12px)` / `font-size: 14px`(布局间距/尺寸/字号裸 px)
- 正例：走 spacing/尺寸 token(Tailwind spacing scale / 项目尺寸变量);token 定义行(`--x-h: 320px`)本身就是 px,合法
- **为什么**:px 合法场景多(1px 边框、box-shadow 偏移、媒体查询),且 token 体系未必有对应值，机械层无法区分合法 px 与硬编码。所以布局 px 是 **WARN 提醒档**(hook 走 `additionalContext` 注入,Claude 知悉可酌情处理),硬编码色值才是 ERROR 拦截档(exit 2 强制修)。规则本:`ts-hardcoded-px-css`(ts 栈跨框架规则,`--stack react` 自动并入;白名单属性法,豁免 1px/0px、`--` 定义行、`styles/`)。

#### `@reference` 不能用 `@/` 别名

- 反例：`@reference "@/styles/tailwind.css";`
- 正例：`@reference "../../styles/tailwind.css";`（相对路径）
- **为什么**：`@tailwindcss/postcss` 在 PostCSS 层自己解析路径，不走 webpack/tsconfig 的 `@/` 别名。写了会报 `Can't resolve '@/styles/...'`，dev server 起不来。改 CSS 报旧错先清 webpack 缓存。

#### scoped CSS 必须项目命名空间前缀全拼

- 反例：`.nx-table-host { }` / `--dt-body-h: 320px;`（缩写前缀，难检索、易撞名）
- 正例：`.<项目前缀>-table-host { }` / `--<项目前缀>-table-body-h: 320px;`（示例按项目实际前缀全拼，如 `myapp-`）
- **为什么**：产品级命名空间，全拼便于全局检索、避免与 antd/Tailwind 类名相撞。组件角色用单段（`table` 不叠成 `<项目前缀>-table`）。详见 `react:react-coding-style`。

### antd

#### 静态方法必须走 `<App>` bridge

- 反例：直接 `message.success('ok')` / `Modal.confirm({...})`（静态方法）
- 正例：`<App>` 包裹根 + `App.useApp()` 拿 `message`/`modal` 实例
- **为什么**：静态方法注入未分层样式，压过 `@layer antd`，弹窗后铃铛变小不恢复。全项目静态调用已批量转完、`tsc` 零错，别再引入新的静态调用。

#### 诊断：首进页面样式错乱（按钮/输入文字变黑）

- 根因：Umi 自动 import 的 `antd/dist/reset.css` **未分层**，压过 `@layer antd`
- 修：确认 reset.css 已被 alias 置空；**先查未分层 reset，再查 state**，别反向

### 数据精度

#### Snowflake ID 禁 `Number()`

- 反例：`Number(id)` / `parseInt(id)`（19 位丢精度）
- 正例：id 类型 `string | number`，直接当字符串用
- **为什么**：超 `2^53`，`Number()` 截断成错误值。后端 Long 已 String 序列化，前端直接当字符串。

### 测试

#### Vitest + jsdom：hook 测试崩溃

- 反例：`pnpm test:run` 跑 hook 测试（import `@umijs/max` 等经 esbuild 转换的模块）报 `Invariant violation: "new TextEncoder().encode("") instanceof Uint8Array" is incorrectly false`，套件整体挂掉、零用例跑
- 正例：`tests/setup.ts` 用 Node 原生 `TextEncoder`/`TextDecoder` 覆盖 jsdom 注入版：
  ```ts
  import { TextDecoder, TextEncoder } from 'node:util';
  globalThis.TextEncoder = TextEncoder as unknown as typeof globalThis.TextEncoder;
  globalThis.TextDecoder = TextDecoder as unknown as typeof globalThis.TextDecoder;
  ```
- **为什么**：jsdom 29 注入的 `TextEncoder` 返回的 `Uint8Array` 与 jsdom 的 `Uint8Array` 构造器不一致，esbuild 依赖该 invariant 崩溃。纯函数测试不 import 经 esbuild 的模块故不暴露，hook 测试一 import `@umijs/max` 即触发。Node 原生 `util.TextEncoder` 返回全局 `Uint8Array` 实例，invariant 成立。这是 vitest + jsdom 29 + 任何经 esbuild 的模块（umi/webpack 链产物）的通用陷阱，不限于本项目。
