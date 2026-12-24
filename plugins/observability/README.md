# observability

跨项目观测采集插件（hook + mod 型）：全事件快照、模式提炼与进程内补采，统一写全局 `~/.nexusops/observation/` 台账。本插件只负责采集。

## 安装

```bash
claude plugin install observability@nexusops-team-plugins --scope user
```

设计为全局常开（跨项目台账），装后重启 Claude Code 生效。

## 组件

### hook

| 事件 | 行为 |
| --- | --- |
| `SessionStart` | 采集会话快照；`obs-doctor.mjs` 检查 `nexusops-observability` 是否就绪，缺失时每会话提示一次。 |
| `UserPromptSubmit` | 采集 prompt 意图与指令。 |
| `PreToolUse`（`Skill\|Agent\|Task`） | 采集 skill 展开、agent 调度信号。 |
| `PostToolUse` | 采集全工具操作与结果摘要。 |
| `Stop` | 采集轮次收尾；`obs-distill.sh` 节流提炼反复失败、重复操作与工具异常候选。 |
| `PreCompact` | 采集压缩前事件。 |

采集失败、CLI 缺失、总开关关闭一律静默 `exit 0`，不阻塞会话。

### mod

| 入口 | 行为 |
| --- | --- |
| `hooks/register.ts` | 进程内补采 skill 展开、agent 启动、token 用量、任务台账，经 `obs-bridge.mjs` 写全局台账。 |

## 配置

`userConfig` 四项，默认常开、失败静默：

| 键 | 默认 | 语义 |
| --- | --- | --- |
| `AINMM_OBS_ENABLED` | 开 | 观测采集总开关；关闭后不再记录使用事件。 |
| `AINMM_OBS_FULL` | 开 | 全记录明细库（prompt 明文 + 完整工具输入 + err 标记）；关闭退回纯聚合口径。 |
| `AINMM_OBS_SEMANTIC` | 关 | Stop 提炼器的语义候选（耗 token）；关闭只产确定性统计候选。 |
| `AINMM_OBS_TRACK_READS` | 开 | 记录 Read 直读 skill/reference 事件（skill-read 指标）。 |

## 依赖

- `nexusops-observability`（capture / distill / report；CLI 缺失时 hook 静默跳过，`obs-doctor` 提示安装）。

## 版本基线

- mod 补采层需 Claude Code v2.1.287+（Desktop v2.1.286+ / VS Code 扩展 v2.1.299+）；旧版本忽略 `modules` 键静默降级。
