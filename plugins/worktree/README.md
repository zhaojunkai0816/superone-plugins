# worktree

Worktree 生命周期与集成协议 + 工作空间写门：派生、同步、合回、冲突解决与清理；主工作区写门、并发写冲突检测与工作空间租约。

## 安装

```bash
claude plugin install worktree@superone-plugins --scope project
```

## 行为

- **主工作区写门**：`WORKTREE_MAIN_CHECKOUT_MODE=deny` 时，主检出写项目内文件被拦并指路派生 worktree（默认 off）。
- **并发写冲突**：非 git 项目在他会话窗口内写过文件时按 `WORKTREE_CONCURRENCY_MODE` 提醒或拦截；gitignore 路径与 linked worktree 放行。
- **工作空间租约**：`.claude/delivery/<id>/` 等交付工作空间同一时间只允许一个会话写入，过期可接管。
- **Worktree 协议**：skill `worktree:worktree-integration` 定义协议，自带 `scripts/worktree-merge.sh` 合并入口；合回前先 `worktree-merge.sh <分支> --check` 看事实，再选 `--ff` 或 `--merge`。并行交付中的 worktree 隔离与波次合并见 `agile:agile-delivery-flow`。

## 配置

配置写在 `project.yaml` / `project.local.yaml` 的 `nexusops.env`：

| 键 | 默认 | 语义 |
| --- | --- | --- |
| `WORKTREE_MAIN_CHECKOUT_MODE` | off | `deny` 时主检出写项目内文件被拦 |
| `WORKTREE_CONCURRENCY_MODE` | deny | 非 git 项目并发门：`deny` / `remind` / `off` |
| `WORKTREE_ACTIVE_MIN` | 10 | 并发活动检测窗口（分钟） |
| `WORKTREE_LEASE_MODE` / `WORKTREE_LEASE_TTL` | remind / 30 | 工作空间租约策略与 TTL（分钟） |
| `WORKTREE_LOG` / `WORKTREE_LOG_DIR` | on / `.claude/logs/hook` | 观测日志开关与目录 |
