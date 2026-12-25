---
name: project-knowledge
description: "用户要「设计 docs 目录、建知识库、做 docs 迁移、写知识文档或 SOP、定知识放哪、审计知识库或查文档过期、查知识怎么找、写 memory 条目或 todo」或提到知识漂移、知识保鲜时加载。项目知识库建设与整理方法论。"
user-invocable: false
---

# 项目知识库建设与整理

## 开工顺序

前置检查：`command -v nexusops-knowledge` 缺失时停下，安装 `npm i -g @nexusops/plugins-knowledge`（Node 24+），不伪造结果。

```bash
nexusops-knowledge docs new <type>            # 不带 type 列出类型与落点
nexusops-knowledge docs check [--type <type>] # ERROR 清零再交付
nexusops-knowledge docs drift                 # 协议挂载文档
nexusops-knowledge freshness                  # 对象轴
nexusops-knowledge audit                      # 深度与指标
```

1. 定位：读 `AGENTS.md` 的目录段或 `docs/README.md` 的知识地图；两处都缺先跑 `docs new readme` 建根。用 `rg` 搜文件名或 frontmatter 的 `description`，命中即停。
2. 新建：跑 `docs new`，文件名、文头与必备小节都由 CLI 生成，不手写；退出 0 即完成。
3. 校验：跑 `docs check`，ERROR 清零再交付。结构或命名类 ERROR 查 [structure.md](references/structure.md)，内容写法类查 [content.md](references/content.md)，深度或保鲜类查 [audit.md](references/audit.md)。
4. 保鲜：按信号选一条，命中项处理完即停。有 `source_files` 或 `anchor_commit` 时跑 `docs drift`；缺协议文档或 `.claude/memory/` 时跑 `freshness`；要查深度与正文指标时跑 `audit`。

交付物取决于场景：用户给场景，得到的是落点、正文骨架或审计记分卡。

## 会话载体

`.claude/todo/` 用 `nexusops-knowledge todo new --slug <kebab>` 生成六段骨架，用 `todo check` 校验命名与完成项残留。

`.claude/memory/` 配 `MEMORY.md` 索引：`memory init` 建空索引；`memory new` 生成文头并补索引：

```bash
memory new --slug <kebab> --description <摘要> --type <user|feedback|project|reference>
```

`memory check` 校验文头与索引一致性。

## 准入与分流速查

写入前过准入三判据，三条全过才写，否则不建文档：长期有效、代码无法直接表达、唯一真相源。三判据决定写不写；都过了，再用 [content.md](references/content.md) 的沉淀判断三问定优先写哪个。

| 知识形态 | 落点 |
| --- | --- |
| 拍板裁定（背景 + 被否备选） | `docs/decisions/`（ADR） |
| 业务规则、领域术语、状态机 | `docs/domain/` |
| 对外契约语义与服务边界 | `docs/services/` |
| 端到端链路与交互流程 | `docs/flows/` |
| 运维操作步骤与故障排查 | `docs/sop/` 或 `docs/troubleshooting/` |
| 会话级经验与偏好（本地不入库） | `MEMORY.md` 配合 `.claude/memory/` |
| 过程态与待办清单 | 项目工作空间或 `.claude/todo/` |

## 语义判定

审计、整理或补全时读 [audit.md](references/audit.md)（审计六维、深度契约、整理动作），只新建或落点核验不读。查正文可读性与引用卫生（长块、长标题、行内路径、墓碑句、根 README 索引）时读 `references/prose-audit.md`（候选定位脚本与逐类判据），不查不读。写正文时读 [content.md](references/content.md)（什么该写、怎么写、回源），不写正文不读。定项目结构时读 [structure.md](references/structure.md)（多模块落位、AGENTS 目录段），单模块既有落点不读。

## 硬约束

- 只写代码、DDL、OpenAPI 推导不出的内容；要清单直接读源，不写也不生成替代文档。
- 断言带证据：结构性断言标 `file:line`，链路配 mermaid，推断显式标 `assumed`、`inferred` 或 `unknown`。
- `confirmed` 文档只给 diff，不直接覆盖；过期即删（git 兜底），不写墓碑句。
