# Vue 2 / options API 存量迁移

只对改到 Vue 2 或 options API 组件的存量项目加载；新项目、纯 Vue 3 组合式代码不读本文件。

- 只维护不新增：新组件、新页面一律 Vue 3 组合式。
- 改到即迁：只重写本次改动涉及的组件，不顺手重写无关组件。
- 迁移期 options 顺序：name → components → props → data → computed → watch → 生命周期 → methods → render。props 用 `Object` 声明或 `PropType<T>`。
- 全局 API 按 Vue 3 官方 mapping 替换，不保留双轨：`new Vue` → `createApp`，filters → 函数或 computed，`$listeners` → `$attrs`。
