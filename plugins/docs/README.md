# docs

文档与知识库治理：项目知识库建设与整理、知识库审计与生命周期治理、知识文档审查与只读起草、prose 审查候选与记忆保鲜 hook。

## 安装

```bash
claude plugin install docs@nexusops-team-plugins --scope project
```

需先添加两个市场：`nexusops-team-plugins`（本插件所属）与 `nexusops-plugins`（依赖的通用插件）。本插件带 hook，项目级启用，不在用户级全局开。

## 入口 command

| 入口 | 作用 |
| --- | --- |
| `/docs:knowledge` | 知识库治理：audit 诊断、organize 整理、curate 生命周期 |

## skill

| skill | 作用 |
| --- | --- |
| `docs:project-knowledge` | 知识库建设与整理：结构与落点、写法、保鲜审计、todo 与 memory 载体 |

## agent

| agent | 作用 |
| --- | --- |
| `knowledge-auditor` | 知识库与文档面审查 |
| `knowledge-author` | 知识文档只读起草与重写 |

## 机制

- 记忆保鲜探测与过期 `.gitkeep` 清理在 SessionStart 静默运行。
- 知识库审计候选脚本：`scripts/prose_candidates.py`。
- 项目标准同步里的 docs 分类对账明细：`references/sync/update-docs.md`（由 `project:sync` 按类别调用）。
- 项目级工程标准与上下文同步由 `project` 插件提供；交付期文档审查由 `agile` 的 `docs-reviewer` 使用本插件方法论。

## 依赖

- `nexusops-knowledge`（docs new / check / drift / freshness / audit）

## 排障

- 入口或角色不出现：确认项目 `.claude/settings.json` 的 `enabledPlugins` 启用了 `docs`，装完重开会话。
- 方法论标「未加载」：确认 `docs:project-knowledge` 可用；不可用时按通用方法执行并把缺的 skill 列为待确认点。
