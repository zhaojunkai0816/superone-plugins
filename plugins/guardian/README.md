# guardian

会话运行时失败循环止损：同一操作连续失败到阈值时提醒先复盘再重试。

## 安装

```bash
claude plugin install guardian@superone-plugins --scope user
```

装后重启 Claude Code 生效。

> 上下文水位与交接接续由公共插件 `session@nexusops-plugins` 提供；主工作区写门、并发写冲突与工作空间租约由 `worktree@superone-plugins` 提供。

## 行为

- **失败循环止损**：同命令失败签名连败达阈值时提醒；首次失败给首因提示，成功即清零。

## 配置

配置写在 `project.yaml` / `project.local.yaml` 的 `nexusops.env`：

| 键 | 默认 | 语义 |
| --- | --- | --- |
| `GUARDIAN_LOOP_THRESHOLD` | 3 | 同签名连败提醒阈值 |
| `GUARDIAN_LOG` / `GUARDIAN_LOG_DIR` | on / `.claude/logs/hook` | 观测日志开关与目录 |

其余键见 `nexusops.env` 注释或 `/guardian:status` 输出。
