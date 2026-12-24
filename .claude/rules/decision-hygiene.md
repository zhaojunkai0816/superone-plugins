---
paths:
  - "docs/**"
  - "README.md"
  - "AGENTS.md"
  - "MEMORY.md"
  - "plugins/*/README.md"
  - ".claude-plugin/**"
  - ".claude/rules/**"
---

# 决策档案保鲜规范（过时即删）

> 决策档案过时 / 被取代即删，不标 deprecated 挂置。

> 存放形态：设计裁定档案在 `docs/decisions/`（ADR，文件命名 `adr-YYYYMMDD-<slug>.md` 日期制不编号——删篇不重排/不留空洞）。

## 检查判定（过时/无用即删）

`docs/decisions/` ADR 满足任一条即删：

- 裁定被后续 ADR 取代（新裁定落盘时检查并删掉被取代的旧 ADR，双向同步）。
- 已被合并进族谱 ADR（保留 `D<n>` 编号与原文件名）或降级为 rules/README 的纯约定，且存活指针与索引已更新。
- 描述的机制/插件/目录已不存在，且无历史参考价值。
- 与 `.claude/rules/` 现行约束矛盾且 rules 是对的（知识过时，走删）。

## ADR 分级与准入

- **全文 ADR**：有备选、跨模块或跨时间约束现状、以后会被反复问「为什么」的决策。一篇一个文件，永久保留（仅按上条删）。
- **族谱 ADR**：同一主题的一簇决策合并进一篇族谱文件，每个决策保留 `D<n>`、原始日期、原文件名与完整正文；新决策往既有族谱加 D，不新开文件。
- **纯约定**：结论已进 `.claude/rules/` 或 README 的单点约定不单独建 ADR，在族谱索引或对应规则里留一行即可。
- **准入门槛**：没有备选、不约束未来、只记录一次执行过程的，不进 `decisions/`——执行记录进 todo/交付台账，研究过程进 topics。

## 墓碑句

一切 living 文档（AGENTS.md / 根 README / 插件 README 与 skill·command 正文 / plugin.json description / rules）命中即删句：

- 描述本仓**自身的演进史**而非现状——「已退役 / 已删除 / 已迁移 / 已并入 /（原 X）」式注记。
- 判据一句话：**删掉这句后，文档仍完整描述现状 → 它是墓碑，直接删**。
- 合法历史只有三个 append-only 的家：git 提交、`docs/decisions/` ADR、`docs/topics/` 文末状态段；living 文档只写现状。
- 边界（功能性内容，不是墓碑）：对外部世界的弃用知识（`datetime.utcnow()` 3.12 弃用、Vue 2 `/deep/` 废弃、WCAG 4.1.1 移除）、面向消费项目的迁移操作指令（update 清理旧 MCP 条目）、领域语义（软删除数据的「已删除」）。

## 检查时机

- 动 `docs/decisions/` 或发版提交时，顺手核对引用它的文档链接是否仍有效。
- 引用 ADR 里的 `file:line` / 运行时行为断言前，先核对当前代码。

## 红线

- **禁**保留「已知过时」的决策挂置（默认直接删，不标 deprecated；deprecated 仅用于有历史参考价值的人工保留场景）。
- **禁**living 文档写墓碑句——删 / 迁对象时同步删光全部引用句，不写「已退役 / 已迁移 /（原 X）」式变更史注记（演进史只进 git / ADR / 状态段）。
- **禁**删后不修正引用它的文档链接。
- **禁**把裁定档案只写记忆不落 ADR——团队级「为什么」进 `docs/decisions/`（分流见 `docs/domain/content-carriers.md`）。
- **禁** tracked 文档（ADR / docs / README）的来源与关联指向 `.claude/todo/`、`.claude/specs/`、`.claude/plans/` 等 gitignore 过程产物；改指 ADR / `docs/` 长期文档。
