# observability

跨项目观测采集：全事件快照与进程内补采，统一写 superone-daemon 本地库（`~/.nexusops/superone/superone.db`）。本插件只负责采集。

## 安装

```bash
claude plugin install observability@superone-plugins --scope user
```

全局常开，装后重启 Claude Code 生效。

## 采集

唯一采集入口 `hooks/scripts/obs-capture.mjs`，数据唯一落点是 superone-daemon 的 SQLite（不写文件台账）：

- **settings hook**（stdin 载荷）：`SessionStart` → `session.start` + `event(session-start)`；`SessionEnd` → `session.end` + `event(session-end)`；`UserPromptSubmit` → `event(prompt)` + `detail(prompt)`；`PreToolUse` → `event(skill|agent)`；`PostToolUse` → `event(edit-post|bash-post|skill-read|tool-post)` + `detail(tool-post)`；`Stop` → `event(stop)`；`PreCompact` → `event(compact)`。
- **mod 补采**（`hooks/register.ts`，经同一脚本 `--append` 模式）：`skill-prompt` / `agent-spawn` / `agent-offer` → `event`；`turn` → `turn.record`（token / 耗时 / 上下文水位 / 模型 / agent / 任务）；`task-start` / `task-end` → `task.start` / `task.end`。
- 写入失败不降级：daemon 不可用 / 超时 / RPC 返回错误时写 stderr 并 `exit 1`，不会静默跳过。

## 配置

| 键 | 默认 | 语义 |
| --- | --- | --- |
| `AINMM_OBS_ENABLED` | 开 | 观测采集总开关 |
| `AINMM_OBS_FULL` | 开 | 写 `observation_detail` 明细（prompt 明文 + 工具输入/响应摘录） |
| `AINMM_OBS_TRACK_READS` | 开 | 记录 Read 直读 skill 的 `skill-read` 事件 |

## 依赖

- `superone-daemon`：默认 socket `~/.nexusops/superone/daemon.sock`（`SUPERONE_SOCKET` 或 `SUPERONE_HOME` 可覆盖）。
- `node`（PATH 上可用）；mod 补采层需 Claude Code v2.1.287+。
