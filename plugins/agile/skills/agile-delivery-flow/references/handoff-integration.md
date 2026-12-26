# handoff 集成（条件性细节）

> 只在准备交接或判断要不要无人值守续做时读。主流程在 SKILL「上下文预算」节。

## 边界

- `session` 插件（公共市场 `nexusops-plugins`）管 handoff 生命周期；agile 管 `delivery.json`。agile 不改 session 的模板、脚本、提示词与默认值。
- handoff 不再带 `delivery` 字段；卡片关联靠 handoff 文件名 slug 包含交付目录 id（`handoff.py new <directory>`）。

## 默认：手动交接

1. `delivery_state.py handoff <directory>` 拿交接片段与 `Next move`。
2. `/session:handoff` 写交接，跑 `handoff.py new <directory>`（slug 用交付目录 id，便于反查）。
3. 正文只写 `What is ruled out` / `Next move` / `Do not`；不复制状态、门控、提交。
4. 停下，给用户 `/agile:director 继续 <directory>`。
5. 不调用 `handoff.py spawn`。

## 无人值守（用户显式动作）

- 开启：由用户显式手动执行 `handoff.py spawn <file>`。模型不得自行决定拉起；session 不提供自动拉起开关或自动调用。
- 前置：交付边界清楚、预算上限已设（`SESSION_HANDOFF_MAX_BUDGET_USD`）、子会话有工作区权限、敏感确认与用户拍板点不会被跳过。
- 子会话顺序：先读 handoff 的排除项与下一步，再跑 `/agile:status <directory>` 读 `delivery.json`，从第一个未完成工作项继续。
- 命中即停：敏感改动二次确认、需要用户拍板、3 轮返工、状态冲突无法用 git 判定。

## 权威顺序

- 交付内容以 `INTENT / PLAN / DESIGN / DECISIONS / SUMMARY` 为准；执行状态以 `delivery.json` 为准；会话叙事以 handoff 为准。
- 冲突时先按 `delivery.json` 恢复执行状态，再删 handoff 里过时的状态句，不反向覆盖核心文档或账本。
- 交付状态 `in_progress/blocked/done` 与会话状态 `active/blocked/done/superseded` 不自动互改。

## 记录落点

| 事实 | 载体 | 入库 |
| --- | --- | --- |
| 交付/工作项状态、门控、提交、凭证 | `delivery.json` | 是 |
| 会话排除项、下一步、禁止动作 | handoff 正文 | 否 |
| handoff 属于哪张卡 | handoff 文件名 slug 含交付目录 id | 否 |
| 交接/拉起/认领事件 | `.claude/logs/handoff/events.jsonl` | 否 |
| 拉起后继会话 | 用户显式执行 `handoff.py spawn <file>` | 否 |
| 「经过 N 次交接」叙事 | `SUMMARY.md` / `DECISIONS.md` 一行 | 是，可选 |

查看某张卡的交接：`delivery_state.py show <directory>` 只读扫描文件名含目录 id 的 handoff，不落盘。

## 不做

- 不把 handoff 写进 `delivery.json`（本地 gitignore 文件，写进 tracked JSON 就是死指针）。
- 不把状态抄进 handoff 正文。
- 不让模型自行 spawn。
