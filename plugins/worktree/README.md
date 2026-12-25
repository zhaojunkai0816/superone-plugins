# worktree

Worktree 生命周期与集成协议：派生、同步、合回、冲突解决与清理。

## 安装

```bash
claude plugin install worktree@nexusops-team-plugins --scope project
```

## skill

| skill | 作用 |
| --- | --- |
| `worktree:worktree-integration` | worktree 集成协议：派生、同步、合回、冲突解决与清理；自带 `scripts/worktree-merge.sh` 合并入口 |

## 使用

- 一任务一分支一 worktree，从集成分支最新提交派生。
- 合回前先跑 `scripts/worktree-merge.sh <分支> --check` 看事实，再按协议选 `--ff` 或 `--merge`。
- 并行交付中的 worktree 隔离与波次合并见 `agile:agile-delivery-flow` 的 `references/batch-splitting.md`。
