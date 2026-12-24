---
name: ui-states
description: "Agile Dev Feature 级 UI 状态契约的方法论与校验：按 screen 列出页面状态、触发条件、期望界面、节点锚点与状态流转，并按适用性列出 coverage 项。当用户要「UI 状态契约、ui-states.json、页面状态清单、状态流转、空态/加载/错误/权限态、弹窗状态、防重复提交、UI 交付门」时使用。"
user-invocable: false
---

# ui-states —— UI 状态契约

> 契约是 Agile Dev 的 Feature 级 UI 交付契约：按 screen 列出状态、触发条件、期望界面、节点锚点与流转，并用固定清单强制逐项表态。
> 正式位置：`features/<epic>/<feature>/ui-states.json`（一个 Feature 一份，多 Story 共享）；草稿放 `.claude/delivery/<id>/design/ui-states.json`。
> 独立页面任务可由调用方指定路径，默认项目根 `ui-states.json`。
> 契约是状态清单的唯一结构化载体；测试设计的状态矩阵只引用 screen/state ID，不复制。
> `feature` / `stories` / `source` / `ac` 是可选的调用方集成字段（如 Agile Dev 追溯），不是独立使用的前提。
> 状态与流转用可选 `ac` 数组挂 AC 溯源，`expected` 只写界面行为，不写 AC 编号。

## 文件与校验

- 字段与方法论全文：[references/ui-states.md](references/ui-states.md)。
- Schema（枚举 / 字段名 / ID 规则唯一来源）：[ui-states.schema.json](schemas/ui-states.schema.json)。
- 示例：[examples/ui-states.example.json](examples/ui-states.example.json)。
- 校验命令（`${CLAUDE_PLUGIN_ROOT}` 指 superteam 插件根；未传 `--states` 默认读当前目录 `ui-states.json`）：
  ```bash
  node "${CLAUDE_PLUGIN_ROOT}/skills/ui-states/scripts/ui-states.mjs" validate --states <契约路径>
  node "${CLAUDE_PLUGIN_ROOT}/skills/ui-states/scripts/ui-states.mjs" report   --states <契约路径>
  ```

## coverage 参考清单（按 Screen 适用性）

参考项：`loading` / `empty` / `no-match` / `error` / `permission` / `extreme` / `disabled` / `submitting` / `success` / `failure` / `overlay-close` / `unsaved-leave` / `responsive-overflow`。

- 按 Screen 类型、业务场景与交互行为列出适用项，不要求每个 Screen 机械填满全部参考项；不适用项可不列，或写 `n-a` + 具体理由。
- 适用项必须完整定义触发条件、期望界面与流转；`covered` 指向状态 ID，`n-a` 写具体理由不能空着。
- 悬空引用、重复项、不可达状态、coverage 类型不符、适用状态缺失均由校验或评审检出。
