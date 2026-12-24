---
name: vue-test
description: "Vue 组件测试。当用户写 Vue 组件单测、断言 emitted 事件、测 store 或 composable、排查 Vue 测试环境报错时加载；提到 @vue/test-utils、mount、stubs、useRouter 注入时也加载。"
user-invocable: false
---

# Vue 组件测试

通用测试纪律（分层判定、断言原则、mock 边界、覆盖率、flaky）加载 `web:web-unit-test`；本篇只写 Vue 特有机制。存量 Jest 按同构迁移直接写 Vitest：`vi.*` 对应 `jest.*`。

## 组件测试骨架

```ts
import { beforeEach, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

beforeEach(() => setActivePinia(createPinia()))

it('触发 update 事件', async () => {
  const wrapper = mount(UserProfile, {
    props: { userId: '1' },
    global: { stubs: { UserAvatar: true } },
  })
  await wrapper.get('[data-testid="profile-save"]').trigger('click')
  expect(wrapper.emitted('update')![0]).toEqual([mockUser])
})
```

- 每例 `setActivePinia(createPinia())`，防 store 状态串例。
- 子组件用 `global.stubs` 桩掉，只测本组件。
- 真发请求的 store 方法用 `vi.spyOn` 打桩。
- 网络 mock 在 API 层（`vi.mock('@/api/user')`），不 mock 组件内部函数。

## Vue 特有断言

- 交互、改 props、改 store 后先 `await nextTick()` 再断言 DOM。不 await 拿到的是旧 DOM。
- 事件用 `wrapper.emitted()` 断言事件名与 payload，不监听 DOM 自定义事件字符串。
- 断言经 DOM、`emitted()`、props 交互；测行为不测实现。

## store 与 composable

- store 测试不挂组件：`setActivePinia` 后调方法，断言状态变化。
- composable 依赖响应式上下文时用 `withSetup` 临时挂宿主组件。
- 纯函数逻辑直接当普通函数测。

## Vue 环境坑

- `useRouter` 返回 undefined：mount 时注入 `createRouter({ history: createMemoryHistory(), routes })` 或桩掉。集成形态只留少量冒烟用例。
- 测试文件类型没被检查：`tsconfig` 的 `include` 加 `*.spec.ts`，用 `vue-tsc --noEmit` 验证。

## 单测批次与需求追踪

单测是每批验证的最后一步：先类型检查加 lint，再 diff 审查，最后只跑改动对应的测试。

- 受影响用例：`vitest related --run <改动文件>`；全量只在交付基线或 CI 跑。
- 用例用项目约定的标注（如 `ac('ORDER-003-ac5', '标题', fn)`）引用 AC ID，只标本用例直接证明的 AC；`describe` / `it` 标题与注释不写 AC ID，禁裸 `AC5`、`§4.1` 与过程语言。
- 红绿证据（先看到失败，再让它通过）加载 `tdd:tdd`。
