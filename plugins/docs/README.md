# docs

文档与知识库治理：知识库建设与整理、审计与生命周期治理。

## 安装

```bash
claude plugin install docs@superone-plugins --scope project
```

## 入口

| 入口 | 作用 |
| --- | --- |
| `/docs:knowledge` | 知识库治理：audit 诊断、organize 整理、curate 生命周期 |

## 能力

- skill `docs:project-knowledge`：结构和落点、写法、保鲜审计、todo 与 memory 载体。
- agents `knowledge-auditor` / `knowledge-author`：知识库审查与只读起草。
- hooks：SessionStart 记忆保鲜与过期 `.gitkeep` 清理；`project:sync` 的 docs 对账明细在 `references/sync/update-docs.md`。
