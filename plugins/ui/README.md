# ui —— UI 专业能力包

面向产品研发的 UI 专业能力插件：一个 `ui` skill 承载全部 UI 专业知识与判断，13 个日常命令作为工作入口。可独立使用，也可被研发流程直接加载。

## 安装

```bash
claude plugin install ui@superone-plugins --scope project
```

## 命令

| 命令 | 场景 |
| --- | --- |
| `/ui:init` | 建立或更新 UI 工作上下文（`PRODUCT.md`） |
| `/ui:tokens` | 初始化、重构或治理设计令牌与漂移门 |
| `/ui:document` | 把现有设计系统记录成 `DESIGN.md` |
| `/ui:extract` | 从现有界面提取可复用组件、令牌与模式 |
| `/ui:design` | 新页面/功能设计或完整重设计 |
| `/ui:shape` | 先规划体验结构与设计方向，出 Brief 不写码 |
| `/ui:polish` | 精修现有界面，保留既有视觉身份 |
| `/ui:distill` | 简化复杂度、去冗余与多余步骤 |
| `/ui:harden` | 加固极端数据、异常、国际化与交互中断 |
| `/ui:critique` | 专业设计评审：层级、体验、认知负荷与启发式 |
| `/ui:audit` | 确定性质量审计：无障碍、响应式、性能、主题、实现完整性 |
| `/ui:verify` | 验证实现与设计的一致性 |
| `/ui:adapt` | 跨设备、屏幕与输入方式适配 |

## Skill

唯一 skill：`ui`（`ui:ui`，`user-invocable: false`，由命令或流程加载）。它按任务模式路由到 references：

- 设计原则与判断框架、产品理解与体验架构、设计交付物与完成判据
- 视觉设计（布局/排版/色彩/动效/响应式/平台）、交互设计与界面文案
- 专项界面模式（表单、数据表格、数据可视化、权限审批、AI/Agent 界面、AI 交付验收）
- 设计系统与令牌/红线、无障碍清单与读屏走查、评审与质量验证

## 职责边界

- **设计系统**：`design-tokens.json` 是令牌唯一值真相；`DESIGN.md` 只留视觉母题、方向、`preset:` 锚与版式骨架决策，不复制令牌值。
- **状态契约**：属于调用方交付流程，本插件只提供状态专业设计信息，不定义其 schema、存储与校验。
- **外部能力**：预设卡、知识库、视觉灵感工具只作候选输入；选定值经本插件归一化进入项目正式资产，不构成第二套标准。
- 每个命令只定义场景、对象、范围与交付物；专业方法全部由 `ui` skill 拥有。

## 依赖

无跨插件依赖；可独立使用。`agile` 交付链的 UI 设计/评审角色通过 `ui:ui` skill 加载本插件能力。

## 结构

```
ui/
├── .claude-plugin/plugin.json
├── commands/          # 13 个日常命令
├── skills/
│   └── ui/
│       ├── SKILL.md
│       ├── references/  # UI 专业知识
│       └── scripts/design-tokens.mjs
└── tests/design-tokens.test.mjs
```
