# 任务中断与自交接模板（HANDOFF）

> 触发判定（命中才读）：任务被中断、门控/失败循环反复不过、同向重试无进展、需换会话续做、guardian 上下文水位提醒或硬门触发后决定收手。

## 落点与命名

- 一律落 `.claude/handoff/`（整目录 gitignore、guardian 预算豁免）。
- 文件名 `handoff-<yyyyMMddHHmmss>-<slug>.md`（时间戳前缀必填；同秒同名脚本自动加 `-2` 后缀）。
- 手动续接：不记账认领、不自动拉起；同一目录至多一份 `status: active`（单一活跃槽）。

## frontmatter

```yaml
---
status: active        # draft | active | blocked | done | superseded（唯一必填）
from: <session-id>    # new 自动填：CLAUDE_CODE_SESSION_ID || unknown
delivery: none        # 可选：superteam 交付目录 id（指向 .claude/delivery/<id>/）
---
```

- `from` 是写交接的会话；两环境变量都缺时记 `unknown`（血缘以 hook 日志为主）。
- `delivery` 非 `none` 时 validate 检查 `.claude/delivery/<id>/` 存在——拼错会断 superteam 反查与日志落点。

## 状态机

```
draft ── validate 通过（自动置 active 并收口其它 active）──▶ active
active ──任务完成，直接改 frontmatter──▶ done
active ──方向不明/需用户拍板，直接改 frontmatter──▶ blocked
active ──另一份交接 validate / activate 通过──▶ superseded（回填 superseded_by）
```

- 只有 `active` 被 SessionStart 注入、被 `prompt` / `spawn` 接受。
- **`draft → active` 由 `validate` 自动完成**，不手改 status；`done` / `blocked` 由接手会话收尾时直接改，无需 validate。
- **回退 / 解 blocked**：跑 `handoff.sh activate <file>`（持锁把目标置 active、清目标自身 `superseded_by`，并把其它 active 置 `superseded` + `superseded_by: <目标文件名>`）。不要「手动改 status 再 validate」。
- 写序保证收口中途崩溃最坏是「0 个 active、目标仍 draft」，重跑 validate/activate 收敛，不会出现 2 个 active。
- 目录出现多份 active 属人工改文件异常：SessionStart 列出并要求 `activate` 选定一份。

## 模板（正文固定三节，其余按需）

```markdown
# HANDOFF — <一句话任务>

User ask (verbatim): <用户原话或关键约束原句；跨代交接必填，不改写>

Stopped by : loop | stuck | budget | boundary | manual
Budget used: <失败签名连败次数 / 已改文件数 / 关键预算占用>

## What is true        本次讨论已确认的结论、决定与事实（含依据；代码事实附命令 + 输出要点）
## What is done        已完成的改动，path:line + 验证方式；已提交的给 commit hash
## Agents              按需：在飞/已完成的子代理：名字、状态、产物落点
## Executions          按需：长耗时工具/后台任务的执行记录（命令、状态、产物路径）
## What is ruled out   已排除的假设及证据 ← 必填
## Where it broke      错误签名（掩码后）、出现次数、最后的命令与输出要点
## Next move           具体的下一步动作（必填，不能是「继续排查」这类空话）
## Do not              刚刚浪费掉预算的那件事——下一个会话禁止重复（必填）
```

`Agents` / `Executions` / `Where it broke` 按实际写，没有就省略。worktree 里未提交的工作把路径、分支与 HEAD 写进 `What is true`；接手先跑 `git status` 核对。

`What is true` 是会话 A 传给会话 B 的上下文主体（讨论共识、决定、已验证结论），`What is ruled out` 记录被否掉的方向与证据；两节一起保证 B 不用重新问、重新推演，不只是记录代码改动。交接相当于跨会话的 compact：把对话里文件读不回来的上下文写成自包含摘要，B 继承后直接接着干。

## 校验（结构门禁）

```bash
bash plugins/guardian/scripts/handoff.sh new <slug> [--delivery <id>]
bash plugins/guardian/scripts/handoff.sh validate <file>
bash plugins/guardian/scripts/handoff.sh activate <file>
bash plugins/guardian/scripts/handoff.sh prompt <file>
bash plugins/guardian/scripts/handoff.sh spawn <file>
bash plugins/guardian/scripts/handoff.sh status
```

- `validate` 是**结构门禁**：查文件名、`status`、`delivery` 目标、`User ask (verbatim)` 与 `What is ruled out` / `Next move` / `Do not` 三节（存在且非 `待填` 骨架占位符）。通过不代表内容质量可执行。
- `validate` 只拦骨架固定占位串（`待填`）；`none` / `无` 是合法内容；`User ask` 只保证非空，verbatim 靠写交接者自觉。
- `prompt` / `spawn` 在 `.claude/handoff/.lock` 内复核结构与 `status: active`；已被收口则拒绝并给出恢复方式。
- 配置键（`HANDOFF_MAX_BUDGET_USD` / `HANDOFF_PERMISSION_MODE` / `HANDOFF_CLAUDE_BIN`）见 [guardian README](../README.md) 配置表。

## 接手纪律

1. 先跑 `handoff.sh validate <file>`（旧格式缺节按报错补齐）。
2. 先通读交接上下文：`User ask` 的原始约束、`What is true` 的已确认结论与决定、`What is ruled out` 的排除项与证据、`Do not`，再核对原方向是否还成立；不要只看 `Next move` 就动手。
3. 证据不足、需要用户拍板或原假设不成立：把 `status` 改为 `blocked` 并写明卡点，停手；不猜着改。
4. 方向成立再动手，验证过的方向不重跑。任务真完成把 `status` 改为 `done`；需要再交接就跑 `handoff.sh new` 写新一代（validate 通过自动收口本代）。

## 长耗时执行与子代理

- 跑过长耗时命令或后台任务时，在 `Executions` 记一行实际状态与产物路径（命令、running/done/unknown、产物）。接手时先看产物是否已存在，再决定等、直接消费还是重跑。
- 子代理不能跨主会话进程存活：spawn 拉起的后继是新进程，原子代理必死；主会话退出前先收割全部后台子代理产出落盘，记住「名字 + 产物路径」，后继读产物重派。
- 子代理水位满时走「收敛 + 结构化返回」而不是 handoff：子代理不写交接文件、不拉起后继会话。

## 止损与边界

- `spawn` 仅在用户明确要求时手动调用，hook 不自动拉起；无认领互斥，重复拉起由用户自己负责。
- 接手会话完成任务后忘记改 `done` 就中断，交接仍 active、下次会被再次注入——收尾时顺手改 `status`。
- 单机本地文件协调：不做队列、跨机接管、并行多活跃槽。

## 写法纪律

1. `User ask` 保留原话：原始需求与关键约束逐字或近逐字段保留，不改写成自己的总结。
2. `What is true` 记上下文：把讨论中确认的结论、决定与依据写全（别只记代码改动），这是下一个会话继承的上下文主体。
3. `What is ruled out` 必填：每个被证伪的方向一行（假设 → 排除证据），确实没有写 `none`。
4. `Next move` 必须可执行：给出具体文件/命令/参数，接手者第一步就能动手。
5. `Do not` 防复读：刚失败 N 次的同一动作写进这里，附失败次数。
6. 写完跑 `validate` 通过后再结束/换会话；再跑 `handoff.sh prompt <file>` 把 stdout 原样放进代码块给用户（新会话可直接粘贴），附交接文件路径。用户明确要求「直接拉起」时才 `spawn`。
