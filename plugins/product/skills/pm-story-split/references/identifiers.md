# 需求与决策标识符

> 文档与代码互相引用时用可解析的 ID；禁只写 `AC5` 或 `§4.1` 这种离开所在文档就找不到的局部编号。

## 标识总表

| 标识 | 含义 | 作用域 | 形态 |
| --- | --- | --- | --- |
| Epic | 一条完整业务能力 | 项目 | `epic-<name>`（目录） |
| Feature | epic 下的功能分组 | epic | `feature-<name>`（目录） |
| Story | 可独立验收的一条需求 | feature | `<domain>-<nnn>` |
| AC | 验收条款 Given-When-Then | story | `<story-id>-ac<n>` |
| INV | 领域不变量 | 域 | `<domain>-inv<n>` |
| ADR | 架构决策记录 | 项目 | `adr-YYYYMMDD-<slug>` |

## 编号规则

- 域前缀先写入 `features/features.json` 的 `prefixes`，小写 2–5 位字母数字，全局唯一、不复用；一个域一个前缀，跨 epic 共享域只登记一次。
- Story 号在所属前缀内分配，形如 `<prefix>-<NNN>`，三位补零，全小写；分配后不重排、不复用；取现有最大值 + 1。Story `id` 写在 `story-*.md` frontmatter `metadata.id` 与 `contract.json` 的 story 上，两处必须一致。
- AC 标签一律带 story ID 前缀；`grep <story-id>` 同时命中定义与代码引用。
- 领域不变量用 `<prefix>-inv<n>`。
- 域前缀不得取保留词 `AC`、`INV`、`D`、`ADR` 或 `PLAT`；跨域约束归权威域或 `PLAT-INV<n>`。
- 禁裸 `INV-N` 和 `ADR-0007` 短号；必须带域前缀或完整日期制文件名。
- 拆分或合并 story 时，旧 ID 标 `superseded` 废弃，新 story 取新号；已删 ID 永不复用。
- JSON 里的枚举值一律小写（`test.layer` 取 `unit` / `api` / `ui` / `e2e`）。

## 定义处与校验

| 类型 | 定义处 | 写法 |
| --- | --- | --- |
| Story | `features/<epic>/<feature>/contract.json` 的 `stories[]` | `id: order-003` |
| AC | contract.json 的 `stories[].acs[]` | `order-003-ac5` |
| INV | `docs/domain/<域>.md` | `**order-inv6**` |
| ADR | ADR 文头 | `name: adr-YYYYMMDD-<slug>` |

- `docs/domain/<域>.md` 跑 `nexusops-knowledge docs new domain --slug <域>` 建骨架。
- 验收：`grep -rn "<ID>" features <code-root>` 必须同时命中定义处和引用处；`story-*.md` 的 AC 标题是定义处。

## 测试层与引用

- 每条 AC 只设一个测试层 `test.layer`（`unit` / `api` / `ui` / `e2e` 之一）；不再写多值 `层级：`。
- 测试引用 AC：只用标注（`@Ac` / `@pytest.mark.ac` / `ac()`），只标本用例直接证明的 AC；标题、docstring 与散文注释不写 AC ID。
- 前端实现侧用 JSDoc `@ac` 标签（如 `@ac iam-005-ac6 iam-005-ac7`）挂声明；Java 实现用 `@Ac` 注解。
- 同一断言命题只有一个完整 owner；其他层只写本层独有事实，不重复主层断言；两层硬编码同一字面量才算重复。
- 代码注释只写规则内容，不写 AC ID（AC 关联走标注 / `@ac` 标签）；ID 写全，不写 URL；只标类或方法级的非显然规则。

## 技术决策与 ADR

- 契约不装 D 决策表；有备选、被拍板的长期技术取舍写 `docs/decisions/` ADR，产出与准入归 `product:spec-design`。
- ADR 用日期制 ID，`name` 就是 ID，不另写 `id`。

## 存量迁移

已有文档里的 `AC1`、`BR-1`、域内决策短号、裸 `INV-N` 和 `ADR-0007` 短号，按「所属 story、域或日期式 ADR 加原序号」渐进迁移；迁移前保持原样，不强制一次改完。旧字段约束 `R<n>` 的取值并入对应 AC 文本后不再保留 R 编号。
