# guardian

会话运行时守护与接续：守失败循环、并发写冲突、上下文水位三个失控面，失控时通过交接续做。

## 安装

```bash
claude plugin install guardian@superone-plugins --scope user
```

装后重启 Claude Code 生效。

## 行为

- **失败循环止损**：同命令失败签名连败达阈值时提醒；首次失败给首因提示，成功即清零。
- **并发写冲突**：跨会话文件改动检测；主工作区写门（`GUARDIAN_MAIN_CHECKOUT_MODE=deny` 时启用）与交付工作空间租约。
- **上下文水位**：状态行显示上下文占用；达到阈值提醒、硬门要求交接，压缩前兜底拦截；子代理水位同步收敛。
- **交接与接续**：`/guardian:handoff` 手动生成交接与续做提示词，`/guardian:status` 查看守卫看板；`SessionStart` 自动注入 active 交接的接手提示。

## 配置

配置写在 `project.yaml` / `project.local.yaml` 的 `nexusops.env`，常用键：

| 键 | 默认 | 语义 |
| --- | --- | --- |
| `GUARDIAN_CONTEXT_MODE` | handoff | `off` / `warn` / `handoff` |
| `GUARDIAN_CONTEXT_WARN` | 60 | 水位提醒阈值（%） |
| `GUARDIAN_CONTEXT_HANDOFF` | 70 | 交接硬门阈值（%） |
| `GUARDIAN_CONTEXT_CRITICAL` | 85 | 临界阈值（%） |
| `GUARDIAN_CONTEXT_WINDOW` | 按模型 | 显式上下文窗口 tokens |
| `GUARDIAN_MAIN_CHECKOUT_MODE` | off | `deny` 时主检出写项目内文件被拦 |
| `GUARDIAN_CONCURRENCY_MODE` | deny | 非 git 项目并发门：`deny` / `remind` / `off` |
| `GUARDIAN_LEASE_MODE` / `GUARDIAN_LEASE_TTL` | remind / 30 | 工作空间租约策略与 TTL（分钟） |
| `GUARDIAN_LOG` / `GUARDIAN_LOG_DIR` | on / `.claude/logs/hook` | 观测日志开关与目录 |
| `HANDOFF_MAX_BUDGET_USD` / `HANDOFF_PERMISSION_MODE` | off / acceptEdits | 拉起后继会话的预算与权限 |

其余键见 `nexusops.env` 注释或 `/guardian:status` 输出。
