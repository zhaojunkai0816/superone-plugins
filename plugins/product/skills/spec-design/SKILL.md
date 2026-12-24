---
name: spec-design
description: "当要划契约与交付设计的边界、记有备选的技术决策（ADR）、或判断技术约束该落哪时使用。"
user-invocable: false
---

# 技术设计边界与 ADR

契约只装需求与验收（见 `product:requirements-design` 与 `references/requirements-lifecycle.md`）。技术约束和实现设计不进 `contract.json`：接口 / 数据模型真相落代码 / OpenAPI / DDL，feature 技术规格落 `features/<epic>/<feature>/spec.md`，有被否备选的长期决策落 `docs/decisions/` ADR，交付批次的实现记录落 `.claude/delivery/<id>/DESIGN.md`。

## 放哪

| 内容 | 落点 |
| --- | --- |
| 可验收行为与精确取值 | `contract.json` 的 AC（唯一验收边界，取值并入 Given / Then） |
| 技术约束（接口 / 数据模型 / 枚举） | 代码、`openapi.json`、DDL（唯一真相源） |
| 有备选、被拍板的长期决策 | `docs/decisions/adr-YYYYMMDD-<slug>.md` |
| feature 技术规格 | `features/<epic>/<feature>/spec.md` |
| 跨系统关键链路 / 状态机 | `docs/flows/<链路名>.md` |
| 本次交付批次的实现记录 | `.claude/delivery/<id>/DESIGN.md` |

## 技术规格

- 每个 feature 一份 `features/<epic>/<feature>/spec.md`，需求定稿后、编码前由架构师产出。它是该 feature 技术设计的唯一真相源：先有规格再写代码，编码按规格实现；增量改动先改规格再改代码，实现与规格冲突按规格修正（确需改设计先回写规格）。
- 按 feature 聚合：职责边界与依赖方向、核心机制、页面与交互、运行配置与故障行为、约束与边界；目标是读这一篇即可理解设计，不必先通读代码。
- 规格是活文档：随实现与增量改动同步更新，只写当前有效设计，不写变更史与墓碑句。
- 接口字段、数据表结构、错误码表、代码入口不复述（代码 / OpenAPI / DDL 可查）；取舍与被否备选归 ADR，技术规格只在相关段落写必要理由，不单列决策表。
- `docs/decisions/` 只收有被否备选的决策，`docs/flows/` 收跨系统链路，`docs/debt/` 收未偿债；技术规格引用它们的编号。
- `.claude/delivery/<id>/DESIGN.md` 是交付批次过程记录（本批文件落位、实施顺序、技术债索引），不入库，不替代 feature 技术规格。

## 禁

- 不把范围边界、结果锚点、D 决策表、验收锚点、文案表、共享基线写进 `contract.json`（与 AC 重复 / 会过期 / 已由代码承载）。
- 不把需求与 AC 写进 `spec.md`（需求验收唯一真相在 `features/<epic>/<feature>/contract.json`）；不另建副本（交付卡或 docs 下的 spec 副本）。
- 不把实现叙事写进契约。
- 不重复抄 AC 已表达的规则。

## ADR 准入

只有「有备选、被拍板、跨 story 或跨 feature 长期约束」才写 ADR；常规实现细节进代码注释、交付设计或批次记录。ADR 用日期制 ID `adr-YYYYMMDD-<slug>`，不用短号；与需求层 AC 编号空间分开。
