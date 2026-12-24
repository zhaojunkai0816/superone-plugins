# 文档体系：放哪、怎么流转、怎么迁移

> 本文件管 `features/` 的目录、契约文件与生成物。story 内容规则见 `product:pm-story-split` 正文；技术设计归 `product:spec-design` skill（不进契约）。

## 两个目录

- `docs/`：知识库（architecture / flows / services / domain / decisions / debt 等），不承需求与契约。
- `features/`：需求与契约。顶层 `features/features.json` 是全局最高契约；每个 feature 一个工作区 `features/<epic>/<feature>/`。

```text
features/
├── features.json
├── epic-<kebab>/
│   └── feature-<kebab>/
│       ├── story-*.md            # 需求内容真相源（用户故事 / AC / Given-When-Then）
│       ├── contract.json         # 机器契约：story 状态 + AC 的 test / impl 关联
│       ├── spec.md               # feature 技术规格（设计实现测试契约，不进契约）
│       └── ui-states.json        # UI 状态契约（有 UI 才建）
```

判定口诀：

- 未确认或方案飘忽，进 `docs/backlog/`。
- 已确认要做，写 `features/<epic>/<feature>/story-*.md` 与 `contract.json`。
- 系统架构进 `docs/architecture/`。

## 全局契约 features.json

- `schema`：1。
- `prefixes`：域前缀注册表，`<prefix>: {domain, epic}`；小写 2–5 位字母数字，全局唯一，不复用。
- `epics[]`：`id` / `title` / `description` / `features[]`（`{id, title, summary}`）/ `order`（story ID 列表）。epic 是最大层级：feature 挂在 epic 下，不再单列顶层 features，不再有 epic 级 rules（与 AC 重复）。
- 唯一手写；改完跑契约校验（`features check`）。

## feature 工作区

- `story-*.md`：需求内容唯一真相源，手写；统一格式：frontmatter（`name: story-<slug>` / `description: <title>` / `metadata.id: <story-id>` / `metadata.type: story`）+ `## 用户故事` + `## 验收标准（AC）`（每条 `### <AC ID> <summary>` + Given / When / Then 三行）。
- `contract.json`：机器契约，只装 story 状态与 AC 关联，不重复 story 正文、summary、Given/When/Then。
- `spec.md`：feature 技术规格（设计实现测试契约），由架构师按 `product:spec-design` 产出；先于编码，增量改动先改规格再改代码。
- `ui-states.json`：UI 状态契约，沿用既有 schema；不改写 story 里的 AC 文本，只引用 AC ID。

## contract.json

顶层：`schema`、`epic`、`feature`、`stories[]`（JSON 字段顺序 epic 在 feature 前）。

- `stories[]`：`id`、`status`、`remaining`、`blocked_on`、`acs`。
- `acs[]`：`id`、`impl`（`features trace` 回写的实现标注行数组 `path:line`）、`test`（`layer` 为测试层枚举；`link` 为测试标注/标题行数组）；可选 `state`（`blocked` / `deferred`）与 `state_reason`。
- 精确取值（长度、格式、阈值、默认值、可配置口径）并入 `story-*.md` 对应 AC 的 `given` / `then` 文本；不设独立字段约束表或 R 编号。
- 没有 `summary` / `scenario` / `user_story`（内容只在 `story-*.md`）；没有 `rules` / `spec` / `dependencies` / `description` / `origin_session_id` / `split_note`。
- JSON 枚举值一律小写（`test.layer` 取 `unit` / `api` / `ui` / `e2e`；`status` 取 `planned` / `in_progress` / `blocked` / `implemented`）。
- `features check` 校验 `story-*.md` 与 `contract.json` 对齐：每个 story id 唯一、AC ID 列表一致、Given/When/Then 齐全。

状态四态：`planned` / `in_progress` / `blocked` / `implemented`。

- `in_progress` 必须有非空 `remaining`；`blocked` 必须有 `blocked_on`；`implemented` 无需附加证据字段，验证证据由 trace 与 git 历史提供。
- feature / epic 状态由脚本按 story 汇总，不落文件。
- 唯一写入口是项目的 feature 契约工具（如 `scripts/features.py`）；story 内容手改 `story-*.md`，状态由 CLI 写。

```text
backlog（未确认）
   │ 确认要做
   ▼
features（需规 + 契约，contract.json）
   │ planned → in_progress → implemented
   ▼
```

## 前缀与 ID

- 前缀在 `features.json` 的 `prefixes` 注册；一个域一个前缀，跨 epic 共享域只登记一次；不改、不复用。
- story ID：`<prefix>-<NNN>`，三位补零，序号取该前缀现有最大值 + 1，不回收；story 跨 feature 迁移 ID 不变。
- AC 一律带 story ID 前缀：`<story-id>-ac<n>`。
- 小写是机器 ID 的规范形态；展示标签（`AC1`）可大写。存量大写 ID 在解析入口归一，新写入一律小写。
- 校验：前缀已注册且与 epic 一致；同前缀序号不重复；AC 前缀与 story 一致；引用可解析。

## AC 与测试层级

- 每条 AC 只设一个测试层 `test.layer`，取值小写 `unit` / `api` / `ui` / `e2e`；不再写多值 `层级：`。
- 一个失败模式一个测试层；其他层只写本层独有事实，不重复主层断言；两层硬编码同一字面量才算重复。
- 测试引用 AC：只用标注（`@Ac` / `@pytest.mark.ac` / `ac()`），一个用例只标本用例直接证明的 AC；标题、docstring 与散文注释不写 AC ID，不关联 AC 的用例不挂标注。
- 前端实现侧没有原生函数装饰器，AC 关联用 JSDoc `@ac` 标签挂在声明上（如 `@ac iam-005-ac6 iam-005-ac7`）；普通注释不写 AC ID。
- `trace` 只扫描测试与实现源码里的标注（`@Ac` / `@pytest.mark.ac` / `ac()` / 前端实现 `@ac` 标签），不扫标题与普通注释：实现标注行写回 `impl`，测试标注行写回 `test.link`（均为 `path:line`），按 `test.layer` 统计测试层覆盖；明细写 `.nexusops/trace/trace.json`。

## 校验与门禁

- `features check`：校验 `features.json`、`contract.json`，并解析 `story-*.md` 校验内容完整性与双方 AC ID 对齐。
- `trace`：只扫描 `@Ac` / `@pytest.mark.ac` / `ac()` / 前端实现 `@ac` 标签，把实现标注行写回 `impl`、测试标注行写回 `test.link`，按 `test.layer` 统计测试层覆盖；WARN 不阻断，明细写 `.nexusops/trace/trace.json`。

## 迁移

- `docs/requirements/` 与 `docs/spec/` 按 feature 迁入 `features/<epic>/<feature>/contract.json`；状态从 `status.yaml` 并入 story 的 `status`。
- 迁移时只保留需求与验收内容（用户故事、AC、状态）；字段约束表里的精确取值并入对应 AC 文本，`fields` 不迁入；`rules` / `spec` / `_baseline` / `anchors` / `D 决策` / `acceptance` / 业务链路覆盖矩阵 / 测试层归属 / 迁移保真清单不进契约。确实有长期技术取舍的写 `docs/decisions/` ADR。
- `ui-states.json` 随 feature 迁入 `features/<epic>/<feature>/`，`source` 指向 `contract.json`。
- 迁移后旧 `status.yaml`、旧 `docs/spec/`、旧 `docs/requirements/` 对应目录随迁删，修正全仓旧路径链接；链接按新位置重写相对路径。

## 红线

- `story-*.md` 是需求内容唯一真相源；`contract.json` 只放状态与 `test` / `impl` 关联，不重复 scenario / summary / user_story；不新建 `_epic.md` / `_feature.md`；feature 技术规格落 `features/<epic>/<feature>/spec.md`，不承载需求与 AC。
- 状态只在 `contract.json` 的 story（AC 例外用 `state`）；不写 Markdown 进度句，不新建 `status.yaml`。
- 前缀先在 `features.json` 注册，小写、唯一、不复用；AC 必须带 story ID。
- 每条 AC 一个测试层；跨层不重复完整断言；文案与错误码引用基线编号。
- `features.json` 只放全局（前缀、epic、feature 索引与实现顺序），不写 story 级内容或状态。
- 可验收行为写 AC 并把精确取值并入 AC 文本；不可验收边界不写进契约（需要约束的不做行为写成 AC）；技术约束/决策不进 contract.json。

越线的代价：story 内容在 md 与 json 双写导致漂移，契约变回设计文档与重复堆叠，追溯断链。
