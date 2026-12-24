---
name: vue-coding-style
description: "Vue 3 组合式 API 编码方法论。当用户写 Vue 3 组件或页面、组织项目目录、起组件名、写 script setup、拆路由、配 ESLint、写注释、定 Pinia 状态放哪或排查响应性踩坑时加载；提到 Vue 3、Nuxt、composables、element-plus、data-testid、defineProps 时也加载。"
user-invocable: false
paths:
  - "**/*.vue"
---

# Vue 前端编码方法论

Vue 编码单一入口：SFC、命名、目录、路由、lint、注释与组合式写法都在本篇。状态管理、性能、组件测试的细则按需加载对应 skill。基线 Vue 3 组合式 API；Vue 2 / options 存量按「存量迁移」处理。

## 目录与落位

`src/` 顶层只放技术分层与共享基建，不出现业务域目录；页面与页面私有的代码收路由页面目录，跨页面共享的按形态分到 `api/`、`composables/`、`components/`、`lib/`。

```
src/
├── api/          # 纯请求、生成契约与共享 query key；不依赖 Vue / 状态库
│   ├── query-keys.ts  # 共享域 base key + key 工厂（纯常量，不是 composable）
│   └── <domain>.ts    # 跨页面共享请求模块
├── components/   # 跨页面共享：common/ + business/<域>/
├── composables/  # 跨页面复用 composable：use-<name>.ts（只导出 useXxx，不混 key 常量）
├── layouts/
├── lib/          # 跨页面非 UI 基础设施：auth/ · 默认值 · 纯函数
├── router/       # modules/ 按域 + guards.ts
├── stores/       # 全局状态（归属见「状态管理」）
├── styles/       # 全局样式与设计 token
├── types/        # 后端契约类型
├── utils/        # 与业务无关的工具
└── views/        # 路由页面：按页面域平铺，不按路由前缀嵌套
    └── order/
        ├── index.ts          # 唯一出口：只 re-export 页面入口（禁 index.ts 写逻辑 / index.vue）
        ├── OrderList.vue     # 页面入口，文件名不加 Page 后缀
        ├── api.ts            # 仅本页使用的请求（没有则省略）
        ├── types.ts          # 纯类型声明
        ├── schema.ts         # 运行时校验（多表单拆 <form>-schema.ts）
        ├── model.ts          # 纯函数：文案映射 / 格式化 / 参数构造
        ├── query-keys.ts     # 仅本页域 key（共享域 base key 从 api/query-keys.ts 扩展）
        ├── components/       # 页面私有组件一律放这里（含模板的列定义放 columns.ts）
        ├── dialogs/
        └── composables/      # 页面私有 composable：use-*.ts，只导出 useXxx
```

- 路由页面按页面域平铺（`views/order/`、`views/users/`），不按路由前缀再嵌一层；页面入口文件名与导出组件名去 `Page` 后缀。
- 提升判定树：请求、composable、key 被 ≥2 个页面域或非页面共享层（`components/`、`composables/`、`lib/`、`router/`）使用 → 顶层 `api/<domain>.ts` 或 `composables/use-<name>.ts`；只被单页使用 → `views/<domain>/`。模块内共享与页面私有混杂时按消费者拆分。
- `api/`：共享请求模块平铺为 `api/<domain>.ts`（多文件才建目录），只放请求、生成物与纯常量，不依赖 Vue / 状态库；请求客户端、拦截器这类基建留在 `api/` 根。
- `api/query-keys.ts`：存在跨页共享查询的域，base key 常量与 key 工厂只在此声明（`export const usersBaseKey = ['users'] as const`）；页面私有 key 用 `[...usersBaseKey, ...]` 扩展，禁硬编码前缀；纯页面域的 base 与工厂放页面 `query-keys.ts`；不 re-export 工厂对象、不建汇总桶。
- `composables/`：跨页面复用的 composable 文件按主 composable 命名 `use-<name>.ts`，只导出 `useXxx`；禁止与页面内 composable 文件同名。
- 页面根只放页面入口、`index.ts` 与非 UI 契约文件（`api.ts` / `types.ts` / `schema.ts` / `model.ts` / `query-keys.ts`）；页面私有 UI 组件一律 `components/`、弹窗一律 `dialogs/`、页面私有 composables 一律 `composables/use-*.ts`，出现该类文件即建子目录。
- `index.ts` 铁律：纯 re-export，只导出页面入口与页面级类型，禁导出 api / composables / model / query-keys / components；只供 router 与外部测试消费，页面内部互引用相对路径，禁引用自身 `@/views/<自身>`。
- `types.ts` 只放纯类型；`schema.ts` 放运行时校验及推断的表单值类型；`model.ts` 只放纯函数（数据转换、文案映射、参数序列化），禁组件模板、composables、浏览器 API。
- 页面文案集中 `messages.ts` 导出 Key-Value 对象，不导出裸字符串常量。
- 跨页面非 UI 基础设施（token 存取、会话过期、权限判断、默认值等）放 `lib/`，按域建子目录。
- 依赖方向是硬门：`api/`、`components/`、`composables/`、`lib/` 禁引用 `views/`；`views/` 只能引本页与顶层共享，页面域之间禁止互引；跨目录一律 `@/` 别名，同目录/子目录才相对路径。规则由 eslint-plugin-boundaries、import/no-cycle、max-params 机械强制；项目已有同方向配置就跳过，不重复追加。
- 页面私有单测与源码同目录（`<Name>.spec.ts` / `use-<name>.spec.ts`，按项目既有测试扩展名统一）；跨页集成测试放测试根目录，共享 mocks/fixtures 统一复用，不在页面测试硬编码全局 mock。
- 参数 >4 收拢成参数对象，禁逐次追加参数。
- 公共组件用 `components/Foo/` 下 `Foo.vue` 加 `index.ts`，引用方固定 `@/components/Foo`。
- 文件路由框架沿用框架目录（Nuxt `pages/`、Umi `src/pages/`、Next `app/`），域名目录就地组织，不另建 `views/`。顶层共享与依赖方向不变。

## 规范优先级

项目既有约定优先，本规范只补没覆盖的部分：

- 有约定跟随项目，不按本规范强改存量。
- 项目无 ESLint 基线时先落团队基线再写码；装不了 lint 就按下方清单人工核，全绿等同 lint 通过。

无基线兜底清单：

- 组件名多词 PascalCase。
- props 只读，emits 显式声明。
- 无裸 `v-html`，控制台只留 warn/error。
- `views/` 单向依赖。
- 参数 ≤4。

## SFC 与 script 结构

单文件组件固定 `template` → `script setup` → `style scoped`，全局样式只进 `styles/`。

`<script setup>` 按区块组织，块间空行：

1. 导入：vue API → 类型 → 三方库 → store → 子组件。
2. 类型定义：Props / Emits 接口。
3. 组件定义：defineProps / defineEmits。
4. 状态：store 实例、ref、reactive、composable。
5. computed。
6. 方法：事件处理器、业务函数。
7. 生命周期。

props/emits 必类型化：

- props 用 `defineProps<{...}>()` 配 `withDefaults` 给默认值。
- emits 用 `defineEmits<{ 'event-name': [arg: Type] }>()`，类型精确到事件参数元组。

## 命名与跨 OS 大小写

- 组件 PascalCase 多词。
- composable、store 用 `use` 前缀。
- 模板事件 kebab-case。

import 路径大小写必须与文件名逐字一致。macOS 默认不区分大小写，Linux 区分；本机跑通不代表 CI 能找到模块。改文件名时全局搜旧名。

## 组件写法

### 组件库选型

- 按项目现状 Grep 确认组件库，不假设某套；表单 API 按项目既有用法。

### 响应性与通信

- reactive 禁直接解构，用 `toRefs()` 或 `ref`。
- 派生值用 computed，不 watch 后赋值存 ref。
- 副作用用 watch。
- 通信 props down / emits up；深层共享用 provide/inject 或状态库，禁逐层透传。

### 复杂交互自查

组件涉及表单、表格或弹窗时，逐项自查：

- 校验时机。
- 提交防重复。
- 开合状态。
- 数据回填。
- 未保存离开二次确认。

二次确认、破坏性操作、离开拦截一律用组件库 Dialog/MessageBox；禁 `window.confirm/alert/prompt`。

### 可测试性锚点（data-testid）

业务组件的可交互元素一律加 `data-testid`：

- 范围：按钮、表单控件、表格行、弹窗及操作按钮、链接、自定义交互控件。
- 命名 `<域>-<元素>`，例如 `order-list-row`、`order-submit-btn`；项目已有约定则跟随。
- UI 自动化经 `getByTestId` 依赖它稳定定位；缺锚点只能退化用脆弱选择器。
- 存量缺失即债，改到哪个组件补哪个；新增代码不留缺失。
- 组件库吞 testid 时按 `autotest:pytest-autotest` 的「选器优先级」处理。

## 状态管理

- 服务端数据（接口结果）走 TanStack Query（`useQuery` / `useMutation`），只在 composables 层调用；接口数据不塞进 Pinia store。
- `queryKey` 用 `query-keys.ts` 工厂；默认策略（`staleTime` / `retry` 等）集中 `api/query-client.ts`，局部覆盖要在该行注明理由；写操作成功后失效受影响 key，乐观更新配 `onError` 回滚。
- 只本页用 UI 状态：组件 ref 或 composable。
- 跨页客户端状态：提升到全局 store，默认 Pinia（Vue 3 官方状态库）；Vuex 只做存量迁移，不新建。
- 有状态逻辑要复用：封装 composable，落点同「目录与落位」。
- 就近优先，提升是例外。
- store 写法细则加载 `vue:vue-pinia`。

## 就近 API

只被一个页面域使用的请求、类型 alias、composables、key 留页面目录（没有私有请求就不建 `api.ts`）；两个以上页面域或非页面共享层共用才提取：请求模块平铺到 `api/<domain>.ts`，共用 composables 放 `composables/use-<name>.ts`（只导出 `useXxx`），共享 query key base + 工厂放 `api/query-keys.ts`（纯常量；`api/` 不依赖 Vue / 状态库），提取时把消费者改过来，原页面目录不留副本。单文件还是拆分跟随项目既有约定。

项目接入 OpenAPI 契约生成（`src/api/schema.gen.ts` 与 `src/api/endpoints.gen.ts`，`openapi:gen` 产出 / `openapi:check` 校验）时：

- 请求只引生成端点 URL 常量（`ENDPOINTS.<GROUP>.<ACTION>`，分组取路径资源段、动作取 `operationId` 去分组前缀，如 `ENDPOINTS.USERS.LIST` / `ENDPOINTS.USERS.DETAIL`；值为契约完整路径模板，不含 method），不在请求函数手写 `/api/...` 或 method 字面量；`.gen.ts` 落 `api/` 层，禁手改。HTTP 方法由请求客户端统一封装的方法函数决定（axios 封装，如 `apiGet` / `apiPost` / `apiPostJson` / `apiPostForm`），路径参数填充、查询串、鉴权头与错误归一在客户端统一处理。
- 手写 API 函数的响应类型直接取自 `components['schemas']`，禁止重复定义镜像后端的 interface；请求入参若含浏览器特有形态（如 `File` 头像）或页面表单约束（必填、空串清空），用页面级命令模型（`pages/*/types.ts` 或表单 schema 推断）承载 UI 约束，由 `api.ts` 适配成 JSON 或 `FormData`（仅文件上传接口用 multipart），不用 `Omit` 改写契约请求类型、不做逐字段 mapper。
- 字段同构直接用生成物类型，仅真实形状分叉（单位换算、枚举转文案、分页结构、null 三态）与前端 UI 模型在域内定义。

无生成接线的项目不适用。

## 路由组织

- 路由组件一律懒加载：`component: () => import('@/views/order')`（经页面域 `index.ts` 入口）。禁静态 import 进路由表，否则全部页面打进首屏 bundle。
- 重型组件（图表、编辑器）用 `defineAsyncComponent`，性能依据加载 `vue:vue-performance`。
- 根路径 redirect 到默认页，换入口只改一行。
- 按域拆 `router/modules/`，守卫集中 `router/guards.ts`，不散在组件里。

## 样式与 lint

- 颜色、间距走项目设计 token 或组件库变量，禁裸 `style="color:#xxx"` 硬编码。
- lint 关键规则、prettier 与分层边界以项目配置为准；本 skill 管编码判据，不复制配置。
- 新项目按基线起步，已有配置以项目为准。

## 注释三层与必覆盖对象

按「会不会被 grep 到」分层，不写复述代码的废话注释：

1. 文件级：公共模块写用途与职责边界。
2. 函数级：导出函数、composable 写 JSDoc 与描述；props 语义写在类型字段，不再逐项 `@param`；其他参数标签按需写，描述只写签名看不出的边界（可空、单位、默认、锚点）；局部函数一行即可。
3. 逻辑级：只解释思路与取舍，例如「二分查找把 O(n) 降到 O(log n)」。

非直觉业务规则加需求追踪号，规则内容在前，完整需求 ID 作尾注：

- 示例：`// 未读不可删：先读后删，未读副本删除拒绝（NOTIF-INV11）。`
- ID 写全域前缀。
- 禁裸需求号（`AC5`、`§4.1`）与链接。
- 禁过程语言（二轮、拍板、待确认），注释只留稳定结论。

必覆盖对象是新增、改动逐一对照的硬基线，不随项目有无样例漂移：

- 导出函数、composable：函数级注释与描述，公共模块补文件级。
- 组件 props/emits：语义写在类型定义或 defineProps 声明一处，组件头一段职责；函数 JSDoc 不复述。
- store 异步 action、非直觉 getter：写明非直觉点。
- 非直觉机制（单飞、去重、竞态、幂等、防御兜底、时序依赖）：写明原因。
- 业务规则、交互约束：规则内容加完整需求 ID 尾注。
- request 拦截器与 helper（token 单飞刷新、错误去重弹栈）：必写。
- utils 导出函数：一句话用途与边界。

项目已有好样例时先 Grep 跟随写法；冷启动区域按本清单兜底。

## 分批编码与四步验证

每批改完跑四步验证，绿了再下一批。任一步红即返工当前批，不攒到最后。

1. 类型检查加 lint，只查改动面。
2. diff 审查：人工审 diff。
3. 受影响单测：全量只在交付基线、公共契约、影响面不可判时跑；内环不跑 `pnpm build`。写法加载 `vue:vue-test`。
4. 注释门：`eslint-plugin-jsdoc` 在 lint 里强制存在性，语义与增量归评审。

性能影响每批必答四问并留结论，不可跳过：

1. 渲染放大：改动会不会让高频交互触发大范围重渲染。
2. 列表与数据规模：列表会到千条级吗，有无一次拉全量、缺分页、缺虚拟滚动。
3. 请求与响应式开销：有无循环内请求、可并行却串行、重复请求未去重。
4. 包体积与加载：路由是否懒加载、重组件是否异步、组件库是否按需引入。

结论三态：`无（理由）/ 有（已按 X 处理）/ 待确认（原因 + 待测点）`。

- 判定为「有」：加载 `vue:vue-performance` 逐条对照。
- 批内无法定论：列入待确认点并给出验证方式，不得默认无影响。
- 「不做」是评估后的结论，不是跳过评估的理由；评估必做不等于微优化必做。

> 项目真实验证命令以项目现状为准；缺失时按通用命令形态（类型检查、lint、单测）执行，不凭记忆臆造。涉及交互、样式补可视化验证。

## 存量迁移（Vue 2 / options API）

只改到 Vue 2 或 options API 存量组件时读 [`references/vue2-migration.md`](references/vue2-migration.md)：只维护不新增、改到即迁、迁移期 options 顺序与全局 API mapping 替换。新项目、纯 Vue 3 组合式代码不加载。

## 反模式

- 禁裸数组声明 props/emits，例如 `defineProps(['title'])`。丢类型后 TS 查不出漏传与错传。
- 禁 `/deep/` 与 `>>>`。Vue 3 编译器不再支持，存量遗留静默失效。
- 禁把跨域组件复制进两个 `views/` 域。两份实现漂移，改一处漏一处。
