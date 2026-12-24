---
name: vue-pinia
description: "Vue 共享状态管理。当用户写 Pinia setup store、定状态放哪、管全局或跨组件共享状态、用 $patch、拆 store 模块，或问 Pinia 还是 Vuex、Vuex 怎么迁 Pinia 时加载；提到状态管理、store 时也加载。"
user-invocable: false
---

# Vue 状态管理

## 拆分与归属

- 一域一 store、一域一文件；状态与操作同生共死，不按实体或页面拆。大项目收 `stores/modules/`。
- 跨域组合在 composable 里调多个 store，store 之间不成环。
- 不进 store：本页用组件 ref 或 composable；跨页真全局（登录态、字典、权限、跨页业务实体）才进。
- 页面跳转带状态优先路由参数或查询串；「以后可能共用」不是进 store 的理由。

## Setup store 三条纪律

- 异步三态统一在 store 管：loading、error、try-catch 在 store 处理一遍，组件只消费。禁组件再包一层重复 try/catch。
- 状态导出 `readonly()`，组件只读，修改走 store 方法。
- 单一数据源：store 有的状态组件不再复制。解构用 `storeToRefs`，需要可编辑副本先拷贝、提交时回写。

骨架按「获取 → 异步操作 → 修改 → 重置」分组方法：

```ts
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

export const useUserStore = defineStore('user', () => {
  const users = ref<User[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)
  const activeUsers = computed(() => users.value.filter(u => u.isActive))

  const fetchUsers = async () => {
    loading.value = true
    error.value = null
    try { users.value = await userApi.getUsers() }
    catch (err) { error.value = err instanceof Error ? err.message : '获取用户失败'; throw err }
    finally { loading.value = false }
  }

  return { users: readonly(users), loading: readonly(loading), error: readonly(error), activeUsers, fetchUsers }
})
```

组件基于 store 的派生优先放 store computed；仅单组件用的留组件 computed。批量更新用 `$patch` 一次提交，禁循环逐条改触发多次订阅。

## Vuex 存量

只维护不新建，改到即迁，不保留双轨。按模块迁移：

1. 记录模块的 action 名与入参签名。
2. 在 `stores/<域>.ts` 建 Pinia setup store：state 换 `ref`，getter 换 `computed`，action 换 async 方法。
3. 同名同参替换 dispatch，例如 `dispatch('order/fetch', id)` 换成 `orderStore.fetch(id)`。
4. 读状态换 `storeToRefs`，不深链 `$store.state.x.y.z`。
5. 该模块调用点切完，删 Vuex 模块，再迁下一个。

迁移期必须扩展 Vuex 时：`store/` 根按 state、getters、mutations、actions 分文件；`modules/` 一域一模块；模块标 `namespaced: true`。
