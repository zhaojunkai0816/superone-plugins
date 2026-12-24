---
name: react-coding-style
description: "React 前端编码方法论。当用户写或改 React / Next.js 组件、拆组件、组织 pages/ 目录、写 hooks 与状态流转、做表单/表格/弹窗交互、补 data-testid 或分批跑前端 Gate 时加载；提到 React 19、shadcn/ui、antd 时也加载。"
user-invocable: false
paths:
  - "**/*.tsx"
  - "**/*.jsx"
  - "**/*.ts"
  - "**/*.js"
---

# React 前端编码方法论

开工先按项目现状确认组件库、样式方案、构建框架、表格组件和设计 token，用 Grep 读 `src/` 与 `package.json` 定，不假设项目用某一套。

## 目录组织

`src/` 顶层只放技术分层与共享基建，不出现业务域目录；页面私有的代码收 `pages/<domain>/`，跨页共享的按形态分到 `api/`、`hooks/`、`components/`、`lib/`。

```text
src/
├── api/                     # 纯请求、生成契约与共享 query key；不依赖 React
│   ├── client.ts · download.ts · notify.ts · query-client.ts
│   ├── schema.gen.ts · endpoints.gen.ts
│   ├── query-keys.ts        # 共享域 base key + key 工厂
│   └── <domain>.ts          # 跨页共享请求模块
├── components/              # 跨页共享 UI：brand/ · layout/ · list/ · states/ …
├── hooks/                   # 跨页共享 hook：use-<hook-name>.ts，只导出 useXxx
├── layouts/ · stores/ · types/ · utils/   # 布局 · 全局状态 · 共享类型 · 工具
├── lib/                     # 跨页非 React 基础设施：auth/ · 默认值 · 纯函数
├── pages/                   # 页面：按页面域平铺，不按路由前缀嵌套
│   └── order/
│       ├── index.ts         # 唯一出口：只 re-export 页面入口组件（禁 index.tsx）
│       ├── OrderList.tsx    # 页面入口，文件名/组件名不加 Page 后缀
│       ├── api.ts           # 仅本页使用的请求（没有则省略）
│       ├── types.ts         # 纯类型声明
│       ├── schema.ts        # Zod 运行时校验（多表单拆 <form>-schema.ts）
│       ├── model.ts         # 纯函数：文案映射 / 格式化 / 参数构造
│       ├── query-keys.ts    # 仅本页域 key（共享域 base key 从 api/query-keys.ts 扩展）
│       ├── components/      # 页面私有 UI 组件一律放这里（含 JSX 的列定义放 columns.tsx）
│       ├── dialogs/         # 弹窗
│       └── hooks/           # 页面私有 hook：use-*.ts，只导出 useXxx
├── router/ · styles/ · theme/
```

- 提升判定树：请求/hook/key 被 ≥2 个页面域或非页面共享层（`components/`、`hooks/`、`lib/`、`router/`）使用 → 顶层 `api/<domain>.ts` 或 `hooks/use-<hook-name>.ts`；只被单页使用 → `pages/<domain>/`。模块内共享与页面私有混杂时按消费者拆分，不整文件提升。
- `api/`：共享请求模块平铺为 `api/<domain>.ts`（该域请求需拆多文件时才建目录），只放请求、生成物与纯常量，不依赖 React / React Query；`api/client.ts`、`api/download.ts`、`api/notify.ts`、`api/query-client.ts`、`api/schema.gen.ts`、`api/endpoints.gen.ts` 这类基础基建留 `api/` 根。
- `api/query-keys.ts`：该域存在跨页共享查询时，base key 常量与 key 工厂只在此声明（`export const usersBaseKey = ['users'] as const`）；页面私有 key 用 `[...usersBaseKey, ...]` 扩展，禁硬编码前缀字符串；纯页面域（auth / admins / login-logs）的 base 与工厂放该页 `query-keys.ts`；不 re-export 工厂对象、不建汇总桶。
- `hooks/`：跨页复用的 hook 文件按主 hook 命名 `use-<hook-kebab>.ts`（如 `use-user-list-query.ts`），只导出 `useXxx`；禁止与页面内 hook 文件同名。
- `pages/` 按页面域平铺（`pages/order/`、`pages/users/`），不按路由前缀再嵌一层；页面入口文件名与导出组件名去 `Page` 后缀（`UserManagement.tsx` 导出 `UserManagement`；路由 `errorElement` 兜底用 `ErrorFallback.tsx` 并在文件头注明，其余错误页同样去后缀）。
- 页面根只放页面入口、`index.ts` 与非 UI 契约文件（`api.ts` / `types.ts` / `schema.ts` / `model.ts` / `query-keys.ts`）；页面私有 UI 组件一律 `components/`、弹窗一律 `dialogs/`、页面私有 hooks 一律 `hooks/use-*.ts`，出现该类文件即建对应子目录，不设数量阈值。`components/` 默认平铺，组件超过约 10 个或出现明显子域时再按功能建二级目录。
- `index.ts` 铁律：纯 re-export，只导出页面入口组件与页面级类型，禁导出 api / hooks / model / query-keys / components，禁 `index.tsx`；只供 `router` 与外部测试消费（`import { UserManagement } from '@/pages/users'`）。页面内部文件互引一律相对路径（`./components/X`、`../types`），禁写 `@/pages/<自身>`，防 `components → index → 页面入口 → components` 循环。
- `types.ts` 只放纯类型声明；`schema.ts` 放运行时校验（Zod / Yup）与由 schema 推断的表单值类型，单页多表单用 `<form>-schema.ts`；`model.ts` 只放纯函数（数据转换、枚举/文案映射、URL/查询参数序列化），禁 JSX、hooks、浏览器 API；含 JSX 的表格列定义放 `columns.tsx`。
- 页面文案集中 `messages.ts` 导出 Key-Value 对象（`export const messages = { saveSuccess: '保存成功' } as const`），不导出裸字符串常量，便于将来切换 i18n 实现。
- 跨页非 React 基础设施（token 存取、会话过期、权限判断、品牌默认值等）放 `lib/`，按域建子目录（`lib/auth/`）；跨页共享组件按域归 `components/<域>/`（如 `brand/`、`layout/`、`list/`、`states/`）。
- 依赖方向单向：`api/`、`components/`、`hooks/`、`lib/` 禁引用 `pages/`；页面域只能引用本页与顶层共享，页面域之间禁止互引；跨目录一律 `@/` 别名，同目录/子目录才相对路径。边界由 `eslint-plugin-boundaries`（elements 含 `page-entry` / `page` / 共享层，禁止共享层→page、page→其他 page 与页面内部引 `@/pages/*`）与 `import/no-cycle` 在 lint 阶段强制；lint 配置按项目现状落地，本 skill 只写判据。
- 页面私有单测与源码同目录：`<Name>.test.tsx`、`use-<name>.test.ts`；跨页集成、路由、API client 测试放 `tests/`；共享 MSW handlers / fixtures 统一 `tests/mocks/`，页面级测试只 import 复用或 `server.use()` 覆盖单点，禁止复制一套全局 mock。
- 样式走 Tailwind + 设计 token，全局样式只进 `styles/`；项目用 CSS Modules 时模块与组件同目录 colocate，仅本页使用。
- 项目用文件路由（Umi `src/pages/`、Next `app/`、Nuxt `pages/`）时，页面放进框架的路由目录，域名目录就地组织，不另建一套并行的 `pages/`。
- 项目是 pnpm workspace（根有 `pnpm-workspace.yaml`）时，先加载 `web:web-workspace` 按其裁定处理安装、依赖方向和 Gate 圈范围，包内部目录仍按本节。

## 复杂交互组件

- 表单的受控与非受控、校验时机（提交时还是实时）和提交防重复（提交中禁用按钮）按项目组件库的既有用法写。
- 表格的列宽、固定列和横向滚动照项目现有列表页的写法，不假设项目用某个表格库。
- 弹窗和抽屉要覆盖打开与关闭、数据回填，以及未保存时离开的二次确认。
- 二次确认、破坏性操作和离开拦截用组件库的 Dialog 或 AlertDialog：shadcn 用 `AlertDialog`，antd 用 `Modal.confirm`（经 `<App>` bridge）。
- 可交互元素一律加 `data-testid`，范围包括按钮、表单控件、表格行、弹窗及其操作按钮、链接和自定义交互控件。命名用 `<域>-<元素>`，例如 `order-list-row`、`order-submit-btn`；项目已有约定则跟随项目。
- UI 自动化依赖 `getByTestId` 靠它稳定定位，缺锚点就只能退回脆弱选择器。
- 存量组件缺 `data-testid` 即视为债，改到哪个补哪个，新增代码不留缺失。
- 组件库吞掉 `data-testid` 时，按 `autotest:pytest-autotest` 的「选器优先级」处理。
- 交互涉及多个状态时按状态机思维设计，覆盖所有 AC 场景：每个状态，以及状态之间允许的转移。

## 状态管理

- 服务端数据（接口结果）统一走 TanStack Query：查询在 hooks 层 `useQuery`，写操作 `useMutation`；接口数据不塞进全局 store，弹窗开关 / 选中项 / 表单草稿这类 UI 状态才放组件 state 或全局 store。
- `queryKey` 用 `query-keys.ts` 工厂；默认策略（`staleTime` / `retry` 等）集中 `api/query-client.ts`，局部覆盖要在该行注明理由。
- 写操作成功后失效受影响 key（至少列表与详情），失效范围按消费方判断；乐观更新必须配 `onError` 回滚。
- 状态就近放在用到它的组件里，跨页共享才提升到全局（store、context 或 model）；副作用只做真正的外部同步（订阅 / 事件监听），派生状态在渲染期计算，事件响应写进事件处理器，不用 `useEffect` 模拟。

## 专项 skill

- 组件 API 设计、boolean props 泛滥、复合组件或 Context 拆分：加载 `vercel:composition-patterns`。
- 页面或路由切换动效、共享元素 morph、列表重排动画：加载 `vercel:react-view-transitions`。
- UI 代码走查、无障碍 / 焦点 / 表单 / 交互合规审查：加载 `vercel:web-design-guidelines`。

## 就近 API

归属按「目录组织」的提升判定树：单页消费的请求、类型 alias、hooks、key 留 `pages/<domain>/`（没有私有请求就不建 `api.ts`）；≥2 页面域或非页面共享层消费才提升到 `api/<domain>.ts`、`hooks/use-<hook-name>.ts`、`api/query-keys.ts`，提取时把消费者改过来，原页面目录不留副本。单文件还是拆分跟随项目既有约定。

项目接入 OpenAPI 契约生成（仓库根 `openapi.json` 快照生成 `src/api/schema.gen.ts` 与 `src/api/endpoints.gen.ts`，由 `openapi:gen` 产出、`openapi:check` 校验）时：

- 请求只引生成端点 URL 常量（`ENDPOINTS.<GROUP>.<ACTION>`，分组取路径资源段、动作取 `operationId` 去分组前缀，如 `ENDPOINTS.USERS.LIST` / `ENDPOINTS.USERS.DETAIL`；值为契约完整路径模板，不含 method），不在请求函数手写 `/api/...` 或 method 字面量；`.gen.ts` 落 `api/` 层，禁手改。HTTP 方法由请求客户端统一封装的方法函数决定（axios 封装，如 `apiGet` / `apiPost` / `apiPostJson` / `apiPostForm`），路径参数填充、查询串、鉴权头与错误归一在客户端统一处理。
- 手写 API 函数的响应类型直接取自 `components['schemas']`，禁止重复定义镜像后端的 interface；请求入参若含浏览器特有形态（如 `File` 头像）或页面表单约束（必填、空串清空），用页面级命令模型（`pages/*/types.ts` 或表单 schema 推断）承载 UI 约束，由 `api.ts` 适配成 JSON 或 `FormData`（仅文件上传接口用 multipart），不用 `Omit` 改写契约请求类型、不做逐字段 mapper。
- 字段结构一致就直接用生成物类型，只有真实形状分叉（单位换算、枚举转文案、分页结构、null 三态）与前端 UI 模型才在域内定义。

没有生成接线的项目不适用这条。

## 分批编码与 Gate

每批改完跑一遍 Gate，绿了再进下一批，不攒到最后；任一 Gate 红了就当场返工当前批。

1. 类型检查和 lint（如 `pnpm type-check` 加 `pnpm lint`），只查改动面。
2. 风险打分：人工审 diff。
3. 受影响单测：只跑受影响集（`vitest related --run <改动文件>` 或指定测试文件），全绿才算过。全量单测只在交付基线、公共契约或影响面不可判断时跑，内环不跑 `pnpm build`。
4. 注释门，交付前自查：
   - 导出的函数、hook、组件、类有 JSDoc 与描述（`eslint-plugin-jsdoc` 在 lint 里强制存在性）。
   - 语义写一处：props / emits 的说明放类型定义的字段注释，函数 JSDoc 不再逐项 `@param`；其他参数标签按需写，描述只写签名看不出的边界。
   - 单飞、去重、竞态、幂等、防御兜底、时序依赖这类非直觉机制，加注释写明原因。
   - 不复述代码的零价值注释；模块头与组件函数首句不重复同一句。
   - 需求追踪号写成「规则内容加完整 ID」的尾注，禁裸 `AC5`、`§4.1` 和过程语言，测试用例名同样适用。
5. 做性能影响评估（见下）。

### 性能影响评估（每批必做）

每批改动回答下面四个问题并留下结论，不允许「没想过」：

1. 重渲染放大：改动会不会让高频交互（输入、滚动、拖拽、hover）触发整棵子树重渲染；props 和 context value 是否每次渲染都换新引用。
2. 列表与数据规模：列表会不会到千条级；有没有一次拉全量、缺分页、缺虚拟滚动、后端字段全量落地。
3. 请求瀑布：有没有父子组件串行取数、循环内请求、本可并行却 await 串行、重复请求未去重或缓存。
4. 包体积：有没有引入大依赖、整包引入组件库、未按需引入、未做路由懒加载。

结论写成下面三态之一并放进本批输出：`性能影响：无（理由）`、`有（已按 X 处理）`、`待确认（原因加待测点）`。

- 判定为「有」时，加载 `vercel:react-best-practices` 按影响分级逐条对照；未安装时按通用性能方法处理并在输出里标注。
- 批内无法定论的，列入待确认点并给出验证方式，不默认无影响。
- 验证工具（Lighthouse CI、bundle 分析、React Profiler）加载 `web:web-performance-testing`。
- 评估必做不等于微优化必做：判定不是热点的，不要撒 `useMemo` 或 `memo`。「不做」是评估后的结论，不是跳过评估的理由。

> 项目真实的 Gate 命令以项目 rules 为准。缺失时按通用命令形态（类型检查、lint、受影响单测）执行，不凭记忆臆造。涉及交互或样式的改动，补一次渲染后的可视化验证。
