# observability

跨项目观测采集：全事件快照、模式提炼与进程内补采，统一写全局 `~/.nexusops/observation/` 台账。本插件只负责采集。

## 安装

```bash
claude plugin install observability@superone-plugins --scope user
```

全局常开，装后重启 Claude Code 生效。

## 采集

- hooks 采集会话、prompt、skill / agent 调度、工具调用、轮次收尾与压缩前事件；`obs-distill.sh` 提炼反复失败、重复操作与工具异常候选。
- mod `hooks/register.ts` 在进程内补采 skill 展开、agent 启动、token 用量与任务台账。
- 采集失败、CLI 缺失或总开关关闭一律静默跳过。

## 配置

| 键 | 默认 | 语义 |
| --- | --- | --- |
| `AINMM_OBS_ENABLED` | 开 | 观测采集总开关 |
| `AINMM_OBS_FULL` | 开 | 全记录明细库（prompt 明文 + 完整工具输入） |
| `AINMM_OBS_SEMANTIC` | 关 | Stop 提炼器的语义候选（耗 token） |
| `AINMM_OBS_TRACK_READS` | 开 | 记录 Read 直读 skill / reference 事件 |

## 依赖

- `nexusops-observability` CLI；缺失时 hook 静默，`obs-doctor` 提示安装。
- mod 补采层需 Claude Code v2.1.287+。
