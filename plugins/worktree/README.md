# worktree

Worktree 生命周期与集成协议：派生、同步、合回、冲突解决与清理。

## 安装

```bash
claude plugin install worktree@superone-plugins --scope project
```

## 使用

- skill `worktree:worktree-integration` 定义协议，自带 `scripts/worktree-merge.sh` 合并入口。
- 合回前先 `worktree-merge.sh <分支> --check` 看事实，再选 `--ff` 或 `--merge`。
- 并行交付中的 worktree 隔离与波次合并见 `agile:agile-delivery-flow`。
