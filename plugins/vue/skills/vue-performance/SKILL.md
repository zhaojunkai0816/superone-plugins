---
name: vue-performance
description: "Vue 性能优化方法论。当用户遇到 Vue 页面卡、首屏慢、包体积大、列表几千条卡顿，或要组件懒加载、按需引入、性能优化时加载；提到虚拟滚动、shallowRef、白屏优化时也加载。"
user-invocable: false
---

# Vue 性能优化

先取证再优化。用 Chrome DevTools Performance/Network、Vue DevTools 渲染耗时、bundle 分析确认瓶颈类别，再动手。没有度量支撑的微优化不做，v-for 里挪一个表达式这类改动尤其不做。

## 先分流

| 现象 | 先看 | 处理 |
| --- | --- | --- |
| 交互卡顿、列表千条级卡 | DOM 数量与重复渲染 | 虚拟滚动、computed 预过滤 |
| 首屏慢、白屏久 | 加载了不该加载的 | 路由懒加载、异步组件、按需引入 |
| 包体积大 | 整包引入、缺分包 | 构建分析确认后再拆 |
| 高频更新卡 | 响应性开销 | shallowRef、$patch、防抖节流 |

拿不准时按「排查顺序」从数据层往下走。

## 渲染

- v-if 真实挂载和卸载，条件少变、初始大概率不渲染（权限块、空态）用它；v-show 只切 `display`，频繁切换（tab、折叠面板、hover）用它。
- 初始渲染成本高且条件常变：先 `v-if` 懒挂载，进入高频切换期后它已常驻。
- 复杂条件收敛成 computed，不裸写进模板。
- 预过滤、预排序进 computed，禁 `v-for` 与同元素 `v-if` 并用，那会先全量渲染再逐个判断。
- 千条级列表上虚拟滚动，库按项目既有依赖 Grep（vueuse `useVirtualList` 或组件库虚拟表格）。全量 DOM 是卡顿根因。

## 加载

- 路由懒加载页面级必做：`component: () => import('@/views/order')`（经页面域 `index.ts` 入口）。禁静态 import 进路由表，否则全部页面打进首屏 bundle。
- 重型组件（图表、富文本、大表格）用 `defineAsyncComponent`，配 `loadingComponent`、`errorComponent`、`delay: 200`，避免加载期白块。
- 组件库按需引入：`unplugin-vue-components` 加对应 resolver。全量样式与全量注册是包体与首屏双杀。
- 包体分析：`vite build` 后用 `rollup-plugin-visualizer` 看 chunk 划分。

## 响应性开销

- 千条级列表或树用 `shallowRef` 加整体替换，例如 `list.value = [...next]`；禁深层 mutate 每条记录。深层代理是首渲染的隐藏大头，列表场景通常只做整体刷新。
- 高频回填、批量导入用 `$patch` 一次提交，禁循环逐条改。
- 输入搜索、resize、scroll 用防抖或节流，vueuse `useDebouncedRef` / `useThrottleFn` 按项目既有依赖。

## 排查顺序

1. 数据太多：分页、懒加载、接口聚合。数据量问题先在数据层切小，再谈渲染层。
2. DOM 太多：虚拟滚动、条件渲染收窄。
3. 重复渲染：key 稳定、computed 缓存、v-show/v-if 选型、`shallowRef`。
4. 加载了不该加载的：路由懒加载、异步组件、按需引入、tree-shaking。

## 验证

- 同条件前后对比：同一输入、同一数据量，优化前后各测一遍，不凭体感宣布「快了」。
- 结论写清数据量、前后指标、环境、结论四项。
- 改善显著留下改动；无改善如实记录并回退无度量支撑的改动。
- 批内无法定论列入待确认点并给出验证方式，不得默认无影响。
- 验证工具见 `web:web-performance-testing`。
