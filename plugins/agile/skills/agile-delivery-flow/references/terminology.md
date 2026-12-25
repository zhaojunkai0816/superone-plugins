# 交付链术语与字段（条件性细节）

> 只在写 `delivery.json`、读门控值或核对旧词时读。流程与职责在 SKILL 与 `terminology` 之外的文件，不在这里重复。

## 对象

```text
任务 → 交付（一张卡） → 工作项（可独立派发/验证/记状态）
                        ├── 阶段 / 波次 / 轮次
                        └── 类型 / 门控 / 凭证
```

「单元」不再用于交付链，统一叫**工作项**；测试领域的「单元测试」保持原词。

交付核心文档是 `INTENT / PLAN / DESIGN / DECISIONS / SUMMARY`；`delivery.json` 只跟踪执行状态（工作项、门控、提交、凭证），不改写核心文档。

## `delivery.json` 顶层

| 字段 | 取值 / 规则 |
| --- | --- |
| `schema` | 固定 `1` |
| `directory` | 与卡目录名一致 |
| `task` | 稳定短名，可省略 |
| `title` | 必填 |
| `status` | `in_progress` / `blocked` / `done` |
| `reference` | 入库路径数组；先卡内、再仓库根；必须被 git 跟踪 |
| `proof` | `{commit, command, result}`；`commit` 40 位完整 SHA；代码交付 `done` 时必填 |
| `items` | 工作项数组 |

## 工作项

| 字段 | 取值 / 规则 |
| --- | --- |
| `sequence` | 工作项编号，如 `U2c`；卡内唯一 |
| `name` | 必填 |
| `type` | `code` / `design` / `test` / `documentation` / `review` / `deployment` / `verification` |
| `status` | `todo` / `in_progress` / `done` / `blocked` / `skipped` |
| `commit` | 40 位完整 SHA；代码工作项 `done` 时必填且可达 |
| `scope` | 代码工作项的文件/glob 数组，可省略 |
| `gates` | 键：`compliance` / `quality` / `test` / `visual` 等；值：`pass` / `fail` / `skip` / `not_applicable` |
| `sensitive` | 敏感改动类别数组，可省略；非空时 `done` 前必须 `confirmation: confirmed` |
| `confirmation` | `confirmed` / `changed` / `not_required` |
| `rework` | 默认 `0`；超过 3 轮停 |
| `dependencies` | 工作项编号数组，可省略 |
| `description` | 一行说明；长叙事进 `DECISIONS.md` |

## 枚举

```text
门控：pass | fail | skip | not_applicable
确认：confirmed | changed | not_required
敏感：payment | authentication | file_transfer | external_service |
      database_migration | release_configuration | dependency_upgrade | public_api_change
```

人读报告可显示 `PASS` / `FAIL` / `SKIP` / `NA`；JSON 内只存小写。

## 旧词映射

| 旧 | 新 |
| --- | --- |
| 单元 | 工作项 |
| 单元号 | `sequence` |
| 单元类型 | `type` |
| 完工自审 | 完工自检 |
| 二次确认自审 | `confirmation` |
| 敏感单元 | 含敏感改动的工作项 / `sensitive` |
| 门控 verdict | `gates` |
| 证据 / 证据指针 | 凭证 / 引用 / 草稿 |
| 批次（交付层） | 波次 / 轮次 / 分段编码 |
| `refs` / `kind` / `id` | `reference` / `type` / `sequence` |
| `Task:` / `Unit:` trailer | `Delivery:` / `Item:`（旧值继续兼容） |
