# 设计红线 lint 基线

> 设计规格里的硬约束分三类：可 lint / 可测试 / 只能评审。可 lint 的必须落成项目 eslint 门（error，或 warn + 存量帽渐进升档）；只写进 `DESIGN.md` 或 `known-bad-patterns.md` 等于没有门。
> 规则是项目级资产（绑定该项目选定的组件库、图标层、设计语言），不并入通用规则集；通用技术红线由项目既有 lint 规则集承担。

## 可 lint 的设计红线

| 约束 | 规则形态 |
| --- | --- |
| 禁用非选定组件库（如 antd） | `no-restricted-imports` |
| 图标只走项目图标层 | `no-restricted-imports` |
| 组件重塑 / 任意值 / 内联样式 / 未知类 / 动态类 | `@shadcn/lint`（shadcn/ui + Tailwind v4 项目，见下节） |
| 禁 Tailwind 原生色阶 / 未声明 token / SVG 裸色值 | `@shadcn/lint` `no-raw-colors`（不能接时退回 `no-restricted-syntax`） |
| 禁令牌外 hex / rgb 字面量（内联样式 / SVG / 类名） | `@shadcn/lint` `no-raw-colors` + `no-inline-styles`（不能接时退回 `no-restricted-syntax`） |
| 禁原生 `confirm/alert/prompt` | `no-restricted-syntax`（CallExpression） |
| 禁整页跳转（`window.location.*`） | `no-restricted-syntax`（Assignment / CallExpression） |
| 项目设计语言（圆角控件 / 发丝边框等） | `no-restricted-syntax` 类名白黑名单 |

## 设计系统组件规则（shadcn/ui + Tailwind v4：`@shadcn/lint`）

shadcn/ui 项目用官方 linter `@shadcn/lint` 管组件使用纪律：组件识别读 `components.json`（或 `settings.shadcn.ui` 声明自研 / 共享 UI 包的 import 前缀），主题 token 读 Tailwind 入口 `@theme`（沿 `@import` 追生成令牌文件），报错会给出组件现成 variant / size、最近语义 token 与刻度值。前置：Tailwind v4、Node ≥ 20.19、ESLint ≥ 9.30 flat；装了 `eslint-plugin-react` 的项目 ESLint 钉 9.x（react 插件尚未支持 10）。

| 规则 | 抓什么 | 应用侧（页面） | 组件库侧（UI 包） |
| --- | --- | --- | --- |
| `no-restyle` | 用 className 重塑组件（padding / 圆角 / 定高定宽 / 文本样式等） | `error` + `allow: ['layout']`（存量项目先 `warn` + 存量帽） | 关闭（组件拥有自己的样式） |
| `no-raw-colors` | 原生调色板色 / 未声明 token / SVG 裸色值 | `error` | `error` |
| `no-arbitrary-values` | `p-[13px]` 等绕开刻度 | `warn`（存量帽）→ `error` | 零存量直接 `error`；有存量先 `warn` |
| `no-inline-styles` | `style` / `<style>` | `warn`（存量帽） | `warn`（动态定位、计算样式合法） |
| `no-unknown-classes` | Tailwind 生成不了的类（拼错、不存在的 token） | 最后加，先 `warn` | 关闭（partial 主题无运行环境） |
| `require-static-classes` | 读不懂的动态类值 | `error` | 关闭（无动态类名时） |

接入片段（与架构红线、手写选择器放在同一 `eslint.config.js`；`ui` 填自研或共享 UI 包的 import 前缀，标准 shadcn/ui 项目由 `components.json` 自动识别，可省略）：

```js
import { plugin as shadcn } from '@shadcn/lint'

{
  files: ['src/**/*.{ts,tsx}'],
  plugins: { shadcn },
  settings: {
    shadcn: {
      ui: '@<pkg>/ui',
      note: '颜色与圆角只用语义 token；新外观加 variant，不放宽调用方 className。',
    },
  },
  rules: {
    'shadcn/no-restyle': ['error', { allow: ['layout'] }],
    'shadcn/no-raw-colors': 'error',
    'shadcn/no-arbitrary-values': ['warn', { allow: ['layout'] }],
    'shadcn/no-inline-styles': 'warn',
    'shadcn/require-static-classes': 'error',
  },
},
{
  // 组件目录：单应用写 src/components/ui/**，workspace 共享包写 packages/ui/src/components/ui/**
  files: ['src/components/ui/**'],
  rules: {
    'shadcn/no-restyle': 'off',
    'shadcn/no-arbitrary-values': 'off',
    'shadcn/require-static-classes': 'off',
    // no-raw-colors / no-inline-styles 在组件目录保持开启
  },
},
```

- 存量渐进：先 `warn` 跑出存量，把 warning 总数写进 `lint` script 的 `--max-warnings <N>` 当帽；新目录 `error`、老目录 `warn`；清干净再升 `error` 并下调帽，最后撤帽。单处豁免写 `// eslint-disable-next-line shadcn/<rule> -- 原因`。
- 组件目录只关调用方规则（`no-restyle` / `no-arbitrary-values` / `require-static-classes`）；`no-raw-colors` 与 `no-inline-styles` 在组件目录仍须开启。
- 修复顺序：用现成 variant / size → 该加 variant 的加 variant → 该开 contract 的开 contract（按组件名正则覆盖 allow）→ 用建议的 token / 刻度值。
- 测试文件与生成目录（`src/styles/generated/**`）排除；`no-unknown-classes` 只对主题加载不完整的项目关闭。
- `no-raw-colors` 开 `scanAllStrings` 可拦普通字符串里的类名（`const cls = 'bg-red-500'`），但其访问器只扫含 `-` 的字符串，裸 hex（`'#ff0000'`）不在射程；要拦 TS 硬编码色，自留一条 `Literal` / `TemplateElement` 正则的 `no-restricted-syntax` 轻量规则，选择器用 `:not(JSXAttribute > *, JSXExpressionContainer > Literal)` 排除 JSX 属性，避免与 `no-raw-colors` 重复报。
- 组件目录是图标白名单层（需直引 lucide-react）时不能整套复用页面的 `DESIGN_IMPORT_PATTERNS`，但 antd 等非选定组件库禁令要单独挂上，别跟着 lucide 一起放行。
- 与手写选择器、`eslint-plugin-better-tailwindcss` 的分工见下节；手写块不再重复写 Tailwind 颜色 / 任意值规则。

### 工具链分工（不重复报同一违规）

- `@shadcn/lint`：设计系统组件使用纪律 + 颜色 token / 任意值 / 内联样式 / 未知类 / 动态类；项目里只保留这一套组件与颜色规则。
- `eslint-plugin-better-tailwindcss`：通用 Tailwind 类质量（冲突 / 重复 / 未知 / 废弃 / 可规范化），不判断组件归属；与 `@shadcn/lint` 并行，各管一层。
- 手写 `eslint.design-rules.mjs`：只写前两者覆盖不到的项目特有红线（禁非选定组件库、图标层、原生弹窗、整页跳转、版式类名白黑名单），不再手写原生色阶 / 任意值颜色 / className 层颜色正则；唯一例外是 TS 字符串裸 hex（`@shadcn/lint` 射程外，接法见上节）。
- 同一处被两套规则同时报时（如未声明的类名），以 `@shadcn/lint` 的 token 语义报错为准，better-tailwindcss 只做通用兜底。

### shadcn 原生组件 token 词表

shadcn registry 原生组件按 shadcn 默认 token 名写类（`bg-background` / `text-foreground` / `border-border` / `ring-ring` / `bg-accent` …），与项目自研语义 token 不是一套词表；直接 `add` 会让这些类在项目里不生成 CSS（静默失效）。项目必须二选一并写进项目规范：

- 推荐：在主题入口（`@import` 生成令牌文件之后）用 `@theme inline` 把 shadcn 默认 token 名映射到项目语义 token（`--color-background: var(--color-canvas)` 等），原生 `add` 的组件直接可用；`tokens:check` 仍只管 `design-tokens.json` 与生成物，别名块不改生成物。`@shadcn/lint` 会读取 `@theme` 里的别名，未映射的默认 token 仍会被 `no-raw-colors` 报出。
- 备选：按项目映射表在 `add` 后逐项改类名。

无论选哪条路，两个同名陷阱一并处理：

- `dark:` 变体：项目用 `.dark` 类切主题时，必须在主题入口声明 `@custom-variant dark (&:where(.dark, .dark *))`。缺了它 `dark:*` 类绑系统偏好而非主题类，出现「系统暗色但应用亮色」的错配；存量代码不用 `dark:` 时无感，registry 组件普遍自带 `dark:`。
- 裸 `--radius`：registry 组件会引用裸 `--radius`（如 `rounded-[calc(var(--radius)-5px)]`）。项目刻度只有 `--radius-*` 时在 `:root` 补一条锚定（如 `--radius: var(--radius-md)`）。别放进 `@theme inline`：裸名无对应 utility，会被 tree-shake，运行时解析不到。

常用映射（按项目实际 token 名调整；已有同名 token 不重复声明，如 `--color-primary`）：

| shadcn 默认 token | 项目语义 token 示例 |
| --- | --- |
| `background` / `foreground` | `canvas` / `ink` |
| `card` / `popover` | `surface-1` |
| `card-foreground` / `popover-foreground` | `ink` |
| `primary-foreground` | `on-primary` |
| `secondary` / `muted` / `accent` | `surface-2` |
| `secondary-foreground` / `accent-foreground` | `ink` |
| `muted-foreground` | `ink-muted` |
| `destructive` | `semantic-danger` |
| `border` / `input` / `ring` | `hairline` / `input-border` / `focus-ring` |
| `sidebar` / `sidebar-foreground` | `canvas` / `ink` |
| `sidebar-primary` / `sidebar-primary-foreground` | `primary` / `on-primary` |
| `sidebar-accent` / `sidebar-accent-foreground` | `surface-2` / `ink` |
| `sidebar-border` / `sidebar-ring` | `hairline` / `focus-ring` |

### cn 工具边界

`shadcn add` 的原生组件从 `cn` 包导入 `cn`（编译版 clsx + tailwind-merge 替代品）。项目若有自定义语义刻度（`text-body-sm` / `font-body` / `bg-surface-2` / `h-toolbar` 等），`cn` 包的默认实例不认识这些刻度，会与同前缀类互吞；**不要让生成组件直接停留在未注册刻度的默认 `cn`**。二选一落地并写进项目规范：

- 推荐：项目本地 `cn` 改用 `cn/config` 的 `createCn` / `extendTailwindMerge` 注册自定义刻度（配置形态与 tailwind-merge 的 `extend.theme` 一致），项目依赖装 `cn` 包；在应用 `tsconfig paths` + Vite `resolve.alias` 里把精确的裸 `cn` 指到本地包装（正则 `^cn$`，别命中 `cn/config`），让 `shadcn add` 的原生 `import { cn } from "cn"` 直接走注册过刻度的实例，不用逐组件改 import。同步让项目 `cn` 合并测试覆盖自定义刻度（`text-body` / `bg-surface-2` 等）验证对齐。
- 备选：不配别名时，`add` 后把生成组件的 `cn` import 改为项目本地 `cn` 路径。

不要把注册过刻度的包装和默认 `cn` 混用；也不要只靠人工记忆改 import。别名方案依赖应用统一构建与测试（source package 的 UI 源码经应用的 tsconfig / Vite 解析）；UI 包若需要独立构建或直接跑 Node，应改为包内 import 本地包装或保留 `add` 后改 import 的步骤。组件的 Radix 依赖统一从 `radix-ui` 统一包导入，不再逐组件安装 `@radix-ui/react-*`。

### `shadcn add` 收尾

1. 先 `pnpm dlx shadcn@latest add <component> --dry-run --view` 看目标文件列表：凡要覆盖已有 `components/ui/*.tsx` 的必须拒绝（`add` 拉依赖组件时会请求覆盖已适配的 button / input 等基础件，非交互执行等于静默丢掉项目适配），只允许落新文件；确需更新已有组件走人工 diff 合并。
2. 在应用根跑 `pnpm dlx shadcn@latest info --json` 对账：`components` 非空、`resolvedPaths.ui` 指向真实组件目录。
3. 按项目 token 词表处理（别名已在 `@theme inline` 则跳过；否则逐项改类名）；确认 `cn` 走项目注册过刻度的包装（别名或改 import）；Radix 组件统一从 `radix-ui` 包导入。
4. 跑 `@shadcn/lint`（`no-raw-colors` error）兜住未声明 token 与组件重塑，再跑项目 `pnpm lint`；生成模板自带默认值（`ring-[3px]` / `text-sm` / `dark:`），不会直接过项目 lint，按项目刻度适配后再收。

## React flat config 片段

> 标准 shadcn / Tailwind v4 项目的颜色与任意值规则由 `@shadcn/lint` 负责，下面片段只留项目特有红线；不能接 `@shadcn/lint` 的旧项目才在 `no-restricted-syntax` 额外保留颜色正则。

项目根新建 `eslint.design-rules.mjs`，只导出规则数组（照抄即用，按项目组件库 / 图标层改文案与路径）：

```js
// eslint.design-rules.mjs —— 项目设计红线（由项目维护）。
// 只导出规则数组，不导出拼好的 config 块：flat config 里同一文件命中多个块时，
// 后写块会整条覆盖先写块的 no-restricted-syntax / no-restricted-imports；
// 设计红线必须与架构红线在同一个配置块里合并声明（骨架 eslint.config.js 已按此接线）。
/** 页面层导入红线：禁非选定组件库与直引图标库。 */
export const DESIGN_IMPORT_PATTERNS = [
  {
    group: ['antd', 'antd/*'],
    message: '项目组件库为 shadcn/ui；基础控件走 src/components/ui，不引 antd。',
  },
  {
    group: ['lucide-react', 'lucide-react/*'],
    message: '图标统一走项目图标层（src/components/icons），不直接引图标库。',
  },
]

/** 页面层设计红线语法规则（原生弹窗 + 整页跳转）。 */
export const DESIGN_SYNTAX_RULES = [
  { selector: "CallExpression[callee.name='confirm']", message: '禁原生 confirm；用组件库 AlertDialog。' },
  { selector: "CallExpression[callee.name='alert']", message: '禁原生 alert；用组件库 Dialog / Toast。' },
  { selector: "CallExpression[callee.name='prompt']", message: '禁原生 prompt；用组件库 Dialog + 表单。' },
  {
    selector: "CallExpression[callee.object.name='window'][callee.property.name='confirm']",
    message: '禁原生 confirm；用组件库 AlertDialog。',
  },
  {
    selector: "AssignmentExpression[left.object.name='window'][left.property.name='location']",
    message: '禁整页跳转；用路由导航（router.push / <Link>）。',
  },
  {
    selector:
      "AssignmentExpression[left.object.object.name='window'][left.object.property.name='location'][left.property.name='href']",
    message: '禁整页跳转；用路由导航（router.push / <Link>）。',
  },
  {
    selector:
      "CallExpression[callee.object.object.name='window'][callee.object.property.name='location'][callee.property.name='assign']",
    message: '禁整页跳转；用路由导航（router.push / <Link>）。',
  },
  {
    selector:
      "CallExpression[callee.object.object.name='window'][callee.object.property.name='location'][callee.property.name='replace']",
    message: '禁整页跳转；用路由导航（router.push / <Link>）。',
  },
]
```

在 `eslint.config.js` 里与架构红线合并进同一块（骨架 `eslint.config.js` 已按此接线）：

```js
import { DESIGN_IMPORT_PATTERNS, DESIGN_SYNTAX_RULES } from './eslint.design-rules.mjs'

{
  files: ['src/**/*.{ts,tsx}'],
  ignores: ['src/styles/generated/**', 'src/components/ui/**', 'src/**/*.test.{ts,tsx}'],
  rules: {
    'no-restricted-imports': [
      'error',
      { patterns: [...DESIGN_IMPORT_PATTERNS /* , 架构红线 patterns */] },
    ],
    'no-restricted-syntax': [
      'error',
      ...DESIGN_SYNTAX_RULES,
      // ...架构红线 selectors
    ],
  },
}
```

- `ignores` 必须排除 `src/styles/generated/**`（生成物允许含裸值）、测试文件（快照 / 固定值）与 UI 基础组件层（workspace 共享包用 `packages/ui/src/components/ui/**`）；该豁免只针对手写的项目红线选择器，`@shadcn/lint` 的 `no-raw-colors` / `no-inline-styles` 在组件目录保持开启。
- flat config 同规则「后写覆盖先写」：设计红线与架构红线都命中 `no-restricted-syntax` / `no-restricted-imports` 时必须在同一配置块合并数组，分块声明会让先写的那组静默失效。
- 组件库不是 antd 的项目删掉 antd 规则，换成实际禁用的库。
- 图标层路径按项目实际改。
- 规则命中即门禁红。
- 禁以 eslint-disable 局部绕过设计红线，误报改选择器作用域。

## Vue / 纯前端适配

- 同一组约束在 Vue 模板里走 `eslint-plugin-vue` 的模板 AST，选择器形态不同。
- 至少先落 `no-restricted-imports` 与 `<script>` 层规则。
- 纯前端（vanilla）无 JSX，落 `no-restricted-imports` + `Literal[value=/#[0-9a-fA-F]{3,8}\\b/]`（JS）与样式文件检查。
- 模板内联样式 / 类名的规则按框架 AST 重写，不照抄 React 选择器。

## 项目设计语言规则（B 类）

视觉语言如果可判（圆角控件、整页跳转、发丝边框、单一强调色），用类名白黑名单落规则：

```js
{
  selector: "Literal[value=/(?:^|\\s)rounded-(?:lg|xl|2xl|3xl)(?:\\s|$)/]",
  message: '控件圆角只用 rounded-md / rounded-sm；大圆角仅限容器。',
}
```

这类规则因项目而异，写在 `eslint.design-rules.mjs` 并注释设计依据。不并入通用规则集。

## 门禁接线

- `pnpm lint` 已包含本配置。
- 项目特有红线（禁库 / 图标层 / 原生弹窗 / 整页跳转 / 颜色令牌）error；组件使用规则按上节档位，存量收敛规则可 `warn` + `lint` script 的 `--max-warnings <N>` 存量帽，帽只降不升，清完升 `error` 后撤帽。
- pre-commit / CI 中与项目通用技术 lint 并行跑：前者管项目设计红线，后者管技术红线。
- 新增设计约束时同步加规则。
- 规则与设计规格不一致时先改规格再改规则。

## 红线

- 禁设计红线只写文档不落 eslint，文档不是门。
- 禁把项目设计规则并入通用规则集：它绑定单个项目的选型。
- 禁手改生成的令牌文件。
- 禁在设计规则里放行整个文件（用 ignores 精确圈生成物 / 测试）。
- 禁组件目录整目录关闭 `no-raw-colors` / `no-inline-styles`（组件目录只关 `no-restyle` / `no-arbitrary-values` / `require-static-classes`）。
