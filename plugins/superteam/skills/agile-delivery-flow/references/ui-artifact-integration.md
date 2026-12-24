# UI 交付契约与 Agile Dev 工作项集成

描述 UI 专业产物如何进入 Agile Dev 的 Feature / Story / 交付体系。只定义交付物归属、落点、生命周期与校验，不复制 UI 专业方法。

## 对象关系

| 对象 | 所属 | 作用 |
| --- | --- | --- |
| Epic | Agile Dev | 组织一组相关 Feature |
| Feature | Agile Dev | 相对完整的功能范围，承载长期需求与设计契约 |
| Story | Agile Dev | 可验证的交付切片，引用契约中的 Screen / State ID |
| `contract.json` | Agile Dev | Feature 的需求与业务验收契约 |
| `ui-states.json` | Agile Dev UI 交付节点 | Feature 的 UI 状态与交互契约 |
| `delivery.json` / 交付卡目录 | Agile Dev | 本次交付过程、决策、评审与证据 |
| 设计规格（UI-DESIGN 等） | 交付产物 | 本次设计规格与交接说明 |

## 存放位置

- 正式需求与设计契约：`features/<epic>/<feature>/`。
  - `contract.json`：需求与 AC 契约。
  - `ui-states.json`：Feature 级 UI 状态契约，一个 Feature 一份，多 Story 共享。
  - `story-*.md`：当前 Story 的实现范围与 AC，通过 screen / state ID 引用状态契约，不复制状态定义。
- 交付过程草稿：`.claude/delivery/<delivery-id>/design/`（参考板 `REFERENCE.md`、设计规格、草稿 `ui-states.json`）。
- 正式 `ui-states.json` 进入 Feature 目录后不留第二份内容；草稿不是正式契约。

## 生命周期

1. Agile Dev 确认本次任务归属的 Feature；Feature 尚未建立时先完成工作项归属，不让 UI 角色猜路径。
2. 检查 Feature 目录是否已有 `ui-states.json`。
3. 已有契约：UI 设计只增量修改本次涉及的 Screen，其他 Screen 不重写（增量保护用 `changeScope.locked`）。
4. 没有契约：UI 设计按本次设计结果建立 Feature 初始契约内容。
5. UI 设计角色返回设计规格、状态契约内容、目标路径与待确认项；不直接写共享交付文件。
6. Agile Dev 主会话验收并写入正式位置，用 `superteam:ui-states` 的校验器校验。
7. Story 与测试设计引用契约中的 Screen / State ID；QA、Developer、Reviewer 读取同一份正式契约。
8. 后续 Story 只做增量维护，不重建整个 Feature 契约。
9. 一个任务涉及多个 Feature 时，分别维护各自的 `ui-states.json`，不创建跨 Feature 大文件。

## 产消分工

- `uiux-designer`：产出 Feature UI 状态契约内容（Screen / State / Transition / coverage），标明本次影响范围；不落盘。
- 主会话：验收内容、写入正式目录、跑校验。
- `qa-designer`：测试设计门读取正式契约，核对当前 Story 涉及的 Screen / State 与 coverage；缺失或校验失败不进编码。
- `react-developer` / `vue-developer`：按契约逐条实现当前 Story 涉及的状态与流转，交付前跑校验。
- `uiux-reviewer`：视觉评审以契约为覆盖依据，逐状态核对；缺关键状态按未覆盖处理。
- `ui` 评审能力：把 `ui-states.json` 当评审输入与证据，不拥有其 schema、存储与校验。

## 校验与写入规则

- 校验命令（`${CLAUDE_PLUGIN_ROOT}` 指 superteam 插件根）：

  ```bash
  node "${CLAUDE_PLUGIN_ROOT}/skills/ui-states/scripts/ui-states.mjs" validate --states <契约路径>
  node "${CLAUDE_PLUGIN_ROOT}/skills/ui-states/scripts/ui-states.mjs" report   --states <契约路径>
  ```

- 退出码：0 通过、1 校验失败、2 用法错误、3 读取 / 解析失败。
- 正式契约校验不通过不得进入编码；草稿文件不能替代正式契约。
- 设计变更先改契约并校验通过，再改实现；实现偏差退开发，规范歧义退设计澄清后同步契约与代码。

## UI 设计方法协作

不同 UI 能力在同一设计任务中的输入输出关系（不是固定流水线，按任务需要参与）：

| 环节 | 主导 | 协作能力与作用 | 产物衔接 |
| --- | --- | --- | --- |
| 需求与场景梳理 | `ui` 设计能力 + Feature/Story 输入 | 参考板与 Feature/Story 为输入；需要外部知识时按需检索 `ui-ux-pro-max` | 产出设计 Brief，作为 `ui` 设计输入 |
| 视觉方向与表现 | 项目设计系统 + `ui` 设计能力约束 | `frontend-design` 提供差异化视觉创意；`ui-style-presets` 提供品牌视觉参考值 | 选定值必须经 `ui` 的设计系统能力归一化进 `design-tokens.json` |
| 设计规格 | `ui` 设计能力 | 线框、版式骨架、令牌与组件规格 | 最终规格以 `ui` 设计规格九项为准；冲突时项目规范 > `ui` > 外部建议 |
| 状态设计 | `ui` 设计能力 | 边界态、空态与状态流转 | 状态契约内容按 `superteam:ui-states` 整理 |
| 前端实现 | React / Vue 开发角色 | 按设计交接与项目规范实现 | 实现遵守设计系统与状态契约 |
| 独立评审 | `ui` 评审能力（经 `uiux-reviewer`） | UI 判据、渲染取证与 a11y 深审 | 结论与门控以 `ui` 设计与评审口径为准 |

- 同一任务不要让多个能力各自跑一套完整设计流程：由当前执行角色决定本次调用哪些能力与顺序，不整套加载。
- 工具不满足时按 `ui` 通用方法继续并如实标注跳过，不阻断主流程。
- 设计系统专项（`/ui:tokens`、`/ui:document`、`/ui:extract`）统一处理 `ui-style-presets` 与 `ui-ux-pro-max` 产出的归一化；正式资产只认 `design-tokens.json` 与 `DESIGN.md`。

## 设计系统变更边界

- 页面设计任务只读取项目现有 `DESIGN.md`、`design-tokens.json` 与组件规范，不做设计系统初始化或重构。
- 涉及 Token、主题、组件规范的新建、重构或系统性治理时 → 转 `/ui:tokens`、`/ui:document`、`/ui:extract` 等 UI 设计系统专项，不在常规 UI 设计路径内执行。
