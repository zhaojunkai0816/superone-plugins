# 纯前端（无框架）初始化标准

> superteam:project-scaffold 的前端部件 reference（无框架形态；React 见 [react.md](react.md)，Vue 见 [vue.md](vue.md)）。只定栈与配置清单；原生 DOM/Web Components 写法按本文件「原生开发纪律」节执行。

## 适用与不适用

适用：静态站点、落地页、单页小工具、少量交互页面、需要嵌入第三方页面的独立小组件、无需前端路由与复杂状态的项目。

不适用：多角色/多模块后台、复杂路由与表单、复杂状态管理、需要成熟组件生态 → 选 [React](react.md) 或 [Vue](vue.md)。

## 版本基线

| 项 | 版本 | 说明 |
| --- | --- | --- |
| Node | ≥ 24（LTS） | engines 声明钉住 |
| 包管理 | pnpm | lockfile 进 git |
| 构建 | Vite 8 + `@tailwindcss/vite` | 多页面用 MPA 多入口 |
| 语言 | TypeScript 6.x | `tsc --noEmit` 只做类型检查 |
| 样式 | Tailwind CSS 4 | CSS 入口 `@import "tailwindcss"`，v4 零配置 |
| 组件 | 原生 DOM / Web Components | 不引入 React/Vue；组件库选型见「原生开发纪律」节 |
| Lint/格式 | eslint 10（flat）+ typescript-eslint + prettier | 格式归 prettier，eslint 用 eslint-config-prettier 让路 |
| 测试 | vitest + `@testing-library/dom` + jsdom | 纯函数与 DOM 行为都可测 |

- 不引入：jQuery、lodash 全量、Bootstrap 等老式全家桶，现代浏览器原生 API 已覆盖。
- 运行时依赖应为 0 或极少；能用平台 API 就不加库。

## package.json 骨架要点

- `"type": "module"`、`"private": true`、`engines.node >= 24`。
- scripts 十一枚（缺一不可）：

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

- devDependencies 关键件：`vite` + `@tailwindcss/vite` + `tailwindcss` + `typescript` + `@eslint/js` + `typescript-eslint` + `eslint-plugin-jsdoc`（65.4.4，注释门）+ `globals` + `eslint-config-prettier` + `prettier` + `prettier-plugin-tailwindcss` + `@types/node` + 测试三件（`vitest` / `@testing-library/dom` / `jsdom`）。

## 工程配置清单

完整 `tsconfig.json` / `vite.config.ts` / `.dockerignore` 见 `assets/vanilla/`。

- `vite.config.ts`：`@tailwindcss/vite` 插件 + `@` alias（`src/`）+ dev 代理（`/api` → 后端）+ MPA 多入口（`build.rollupOptions.input` 列出各 `.html`）。
- 设计令牌（必配）：根 `design-tokens.json` 是唯一真相；按 `ui:ui` 拷 `scripts/design-tokens.mjs`、生成 `src/styles/generated/`（CSS 主题变量 + TS 常量）；样式只用生成变量，不散落魔法色值。
- 设计红线（必配）：按 `ui:ui` 落 `eslint.design-rules.mjs` 并在 `eslint.config.js` 引入，禁令牌外色值、禁原生弹窗、禁整页跳转、图标只走项目图标层；纯前端按 Literal 规则适配。
- `tsconfig.json`：strict、`lib` 含 `DOM`/`DOM.Iterable`/`ES2022`、paths alias 与 vite 一致、`noUncheckedIndexedAccess`。
- prettier：只留 `prettier.config.mjs`（不用 `.prettierrc`：strict JSON 写不了注释，调参理由无处记；同目录存在 `.prettierrc` 时它优先，Tailwind 插件静默失效），`.prettierignore` 排 dist；Gate2 跑 `pnpm format:check`。
- `eslint.config.js`（flat）：`@eslint/js` + `typescript-eslint` + `globals.browser` + `eslint-plugin-jsdoc`（注释门），末位挂 `eslint-config-prettier`。
- 注释门（必配）：`eslint-plugin-jsdoc` 65.4.4（`flat/recommended-typescript`）+ `require-jsdoc` / `require-description`，导出函数 / 类 / Web Component 必须有 JSDoc 与描述；TS 类型走签名，props 语义写类型字段，其他参数标签按需写；JSDoc 不写 `{type}`；块标签前空一行；`pnpm lint`（Gate2）强制，违规即红。
- `.gitignore`：node_modules / dist / *.local。

格式基线（照抄即用，全仓唯一一份）见 [frontend-shared.md](frontend-shared.md) 的「格式基线」。

Lint 基线（flat config，照抄即用）：

完整文件：[`assets/vanilla/eslint.config.js`](../assets/vanilla/eslint.config.js)。

## 目录骨架

多页面用根级 `.html` 入口 + `src/pages/<page>/` 脚本；不用前端路由，页面跳转走原生 `<a href>`。

```
index.html                     # 首页入口
about.html                     # 其他页面入口（每页一个，Vite MPA 多入口）
src/
├── pages/
│   └── home/
│       └── main.ts            # 与根级 index.html 对应
├── components/                # 可复用 DOM 片段 / Web Components
├── api/                       # fetch 封装（跨页面共享）
├── utils/                     # 纯函数
├── styles/                    # 全局样式 + Tailwind 入口
├── types/                     # 全局类型
└── assets/                    # 图片、字体等
```

- 页面：一个 HTML 入口 + 对应 `src/pages/<page>/main.ts`；页面私有逻辑/样式放该页目录内，跨页面复用才提升到顶层 `components/`、`api/`、`utils/`。
- 不需要客户端路由：多页面导航用原生链接，确需 SPA 路由/复杂状态 → 改选 React/Vue，不在纯前端里手写 mini 路由。
- 组件：可复用 UI 用 Web Components（`customElements.define`）或返回 DOM 的纯函数；样式隔离需求明确时才用 Shadow DOM。
- 初始化边界：只落应用壳/欢迎页与空页面目录，不建业务页面/业务组件/业务接口，业务页面由需求开发按上述落位规则新增。

## 原生开发纪律（禁手搓组件库）

- 基础控件禁手搓：按钮、输入框、下拉、弹窗、日期选择、Toast 等，不允许用裸 `div` + CSS 拼一套。优先原生语义 HTML（`<button>` / `<input>` / `<select>` / `<dialog>`）配合 Tailwind 与可访问性属性。
- 需要成体系组件库时：选 Web Components 形态的库（如 Shoelace / Web Awesome），或改选 React + shadcn/ui（shadcn/ui 仅 React，纯前端项目不适用），禁止自研一套设计系统。
- 语义与可访问性：可点击元素用 `<button>`/`<a>`，不用 `<div onclick>`；表单控件配 `<label>`；弹窗用 `<dialog>` 并管理焦点；键盘可达。
- DOM 操作：事件用事件委托；渲染用户输入用 `textContent`/DOM API，禁 `innerHTML` 拼接未转义内容（XSS）；重复片段用 `<template>` 克隆。
- 状态：模块级状态 + `CustomEvent` 通信；不要手写 mini 框架（响应式/虚拟 DOM）。
- 请求：统一 `api/` 封装 `fetch`（AbortController 超时、非 2xx 抛错、JSON 解析），页面不裸写 fetch。
- 兼容：只面向现代浏览器（ES2022+）；不引 polyfill，除非项目明确要求旧浏览器。

## 测试基建

- vitest + jsdom + `@testing-library/dom`：纯函数单测、DOM 行为测试（渲染/事件/可访问性）；测试目录起步 `tests/`。

## 对账扫描面

- 读 `package.json` 的依赖、scripts 与配置文件存在性。
- 读 `design-tokens.json`、`scripts/design-tokens.mjs`、`src/styles/generated/` 与 `eslint.design-rules.mjs`，核对 prettier 配置唯一。
- 核对注释门：`eslint-plugin-jsdoc` 是否已接、`pnpm lint` 是否强制。
- 契约生成接线与格式基线读 [frontend-shared.md](frontend-shared.md)。

## 冒烟验证

`pnpm dev` 打开页面；对账复验加 `pnpm test` 空跑。完整迁移冒烟见 [frontend-shared.md](frontend-shared.md)「版本迁移」。

## 专属红线

- 不用 React / Vue；原生 DOM / Web Components 写法按本文件「原生开发纪律」节。
- 禁手搓组件库，注释门 `eslint-plugin-jsdoc` 必开，违规即 Gate2 红。
- 设计约束按 [frontend-shared.md](frontend-shared.md)「前端专属红线」执行。

## Checklist

- [ ] Node ≥24 + pnpm + Vite 8 + TS 6 + Tailwind 4，版本对表无漂移。
- [ ] scripts 齐（type-check / lint / format / format:check / tokens:generate / tokens:check / test 在列）。
- [ ] eslint flat + prettier（prettier.config.mjs，无 `.prettierrc`）+ tsconfig strict + alias；`pnpm format:check` 零差异。
- [ ] 注释门落：`eslint-plugin-jsdoc` 已配，导出函数 / 类 / Web Component JSDoc 完整，`pnpm lint` 零错。
- [ ] Tailwind 4 经 vite 插件接入，CSS 入口 `@import "tailwindcss"`。
- [ ] 设计令牌：根 `design-tokens.json` 存在，`scripts/design-tokens.mjs` 已拷，`src/styles/generated/` 已生成且 `pnpm tokens:check` 零漂移；DESIGN.md 无令牌值副本。
- [ ] 设计红线：`eslint.design-rules.mjs` 已落并接入；令牌外色值 / 原生弹窗 / 整页跳转零命中。
- [ ] 多页面入口在 `vite.config.ts` 的 MPA input 中列全。
- [ ] 无框架依赖（无 React/Vue/jQuery）；基础控件未手搓。
- [ ] vitest + @testing-library/dom + jsdom 配好，`pnpm test` 空跑绿。
- [ ] `pnpm dev` 起得来、代理到后端 health 可通。
