# worktree

Worktree 生命周期与集成协议：`merge-worktree` skill（可直接人工调用，按策略集成并清理 worktree 任务分支），以及主工作区写门与会话开始同步两个无状态 hook。

## 安装

```bash
claude plugin install worktree@superone-plugins --scope project
```

## 入口

| 入口 | 作用 |
| --- | --- |
| `/worktree:merge-worktree [<分支>] [--keep-worktree] [--message <提交信息>]` | 集成 skill（可直接人工调用）：同步集成分支、看事实、按策略选择 `--ff` / `--rebase` / `--squash` / `--merge`，成功后自动清理 worktree 与分支；含建树/同步/冲突/清理协议 |

## 行为

- **主工作区写门**：`WORKTREE_MAIN_CHECKOUT_MODE=deny` 时，主检出写项目内文件被拦并指路派生 worktree；gitignore 路径与 linked worktree 放行（默认 off）。
- **会话开始同步**：`SessionStart` 时按 `WORKTREE_SESSION_SYNC` 决定是否拉取远端代码（默认 off）。
- 两个 hook 均无状态：不写 `.claude/`，不接 daemon。
- 集成脚本 `skills/merge-worktree/scripts/merge.sh`：`--check` 输出集成事实与建议策略（含 pushed / shared / shared_reason / merged / pending_squash / git_operation / ledger_restricted / rewrite_allowed / conflict_risk）；执行时按策略传 `--ff`、`--rebase`、`--squash`（可 `--message`）、`--merge`；`shared` 或 `ledger_restricted` 为 `unknown` 时需确认后用 `--allow-rewrite` 放行 `--rebase` / `--squash`。

## 依赖

- Python 3.11+：hook 脚本 `hooks/scripts/worktree_hook.py`（仅标准库，不依赖 Node）。

## 配置

配置写在 `project.yaml` / `project.local.yaml` 的 `nexusops.env`：

| 键 | 默认 | 语义 |
| --- | --- | --- |
| `WORKTREE_MAIN_CHECKOUT_MODE` | off | `deny` 时主检出写项目内文件被拦 |
| `WORKTREE_SESSION_SYNC` | off | `SessionStart` 同步档位：`off` / `fetch`（只拉远端引用并提示落后）/ `ff-only`（主检出干净且集成分支有 upstream 时 `git pull --ff-only`） |
| `WORKTREE_HASH_LEDGER` | 未设置（unknown） | 显式 `on` / `off` 声明是否存在按哈希记录的溯源台账；未设置时 `--check` 输出 `ledger_restricted: unknown`，`--rebase` / `--squash` 需确认后加 `--allow-rewrite` |
