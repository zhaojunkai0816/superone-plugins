# hook 日志字段与动作

> 适用项目级 `.claude/logs/hook/`。guardian 与 host CLI 写入端共用本表，驾驶舱 hooks 页按同名规则归一展示。

## 目录布局

| 路径                                          | 内容                                                                 |
| --------------------------------------------- | -------------------------------------------------------------------- |
| `sessions/<YYYYMMDDHHMMSS>-<session_id>/<生产者>.jsonl` | 会话聚合流水，一行一决策（`guardian.jsonl` 收哨兵与门禁、`host.jsonl` 收 lint / 提交门，行内 `plugin` / `hook` 字段区分） |
| `sessions/<YYYYMMDDHHMMSS>-<session_id>/guardian-state.json`       | 守卫会话状态（24h TTL）                                              |
| `guardian-last-session-summary.json`          | 跨会话接续摘要（24h 过期）                                           |
| `guardian-file-changes.jsonl`                 | 跨会话文件改动流                                                     |
| `guardian-lease-state.json`                   | 工作空间租约表                                                       |
| `guardian-hook-errors.jsonl`                  | hook 引擎异常留痕                                                    |

目录名 = 会话首写时间（本地，精确到秒）+ `-<session_id>`（完整会话标识），同名可按时间排序且一眼认出归属；目录归属按内容认领（状态或流水的 `session_id`），完整会话标识唯一故无须消歧后缀。过渡期读端兼容上一版布局（`state/` 目录与 `errors.jsonl` 旧名），SessionStart 一次性迁移。

命名与字段规范：状态 / 流水文件名 `<插件>-<hook 或域>-<语义后缀>`（`-summary` / `-state` / 流水 `.jsonl`）；状态 json 键用常用英文名词（`description` / `time` / `issues` / `updated_at`），禁动词键与生造缩写；**提醒类 hook 不落控制状态文件**——提醒跟着问题状态走（每会话直注、修好即静默）。

目录 700、文件 600；单文件超过 5MB 轮转为 `.1`；SessionStart 清理超过 14 天的会话流水与超过 24 小时的会话状态。

## 公共字段

| 字段         | 含义                                                         |
| ------------ | ------------------------------------------------------------ |
| `timestamp`  | 带时区偏移的 ISO 8601 时间，例如 `2026-12-03T20:17:00+08:00` |
| `session_id` | 宿主会话标识                                                 |
| `plugin`     | 写日志的插件名                                               |
| `hook`       | 产生记录的 hook 名                                           |
| `event`      | 宿主事件名，例如 `PreToolUse`                                |
| `action`     | 动作码，按 hook 解释                                         |
| `summary`    | 一句中文摘要，直接读这一行即可                               |

命名规则：字段用全称 snake_case，不用 `ts` / `sid` / `sig` / `pct` 这类缩写；路径字段统一 `file_path`；数量字段带对象前缀，例如 `file_count` / `failure_count` / `context_tokens`。

## guardian 事件

| hook              | action                      | 含义                               | 主要字段                                                                                 |
| ----------------- | --------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------- |
| `write-guard`     | `handoff-write`             | 写交接文件，不进改动记录           | `file_path`                                                                              |
| `write-guard`     | `concurrent-deny`           | 其他会话正在写，拦截               | `file_path` / `concurrent_session_count`                                                 |
| `write-guard`     | `concurrent-remind`         | 其他会话正在写，只提醒             | 同上                                                                                     |
| `write-guard`     | `concurrent-activity-remind`| 其他会话有活动零写入，一次性提醒   | 同上                                                                                     |
| `workspace-lease` | `lease-acquired`            | 取得工作空间租约                   | `workspace_key` / `lease_fence`                                                          |
| `workspace-lease` | `lease-renewed`             | 续租                               | 同上                                                                                     |
| `workspace-lease` | `lease-takeover`            | 接管过期租约                       | 同上                                                                                     |
| `workspace-lease` | `lease-conflict`            | 其他会话持有，提醒或拦截           | 同上                                                                                     |
| `loop-sentinel`   | `count`                     | 失败签名计数                       | `failure_command` / `failure_error` / `failure_count`                                    |
| `loop-sentinel`   | `warn`                      | 连败达到阈值，注入提醒             | 同上                                                                                     |
| `loop-sentinel`   | `clear`                     | 同命令成功，清零失败计数           | `cleared_signature_count`                                                                |
| `error-triage`    | `triage`                    | 首次失败的首因分类                 | `failure_cause` / `failure_count`                                                        |
| `file-changes`    | `add`                       | 记录会话改动文件                   | `added_file_count` / `total_changed_files`                                               |
| `guardian`        | `reset`                     | 用户发消息，重置失败计数           | `failure_signature_count`                                                                |
| `adapter`         | `event-mismatch`            | 宿主事件与子命令不匹配，丢弃       | `received_event` / `expected_event` / `subcommand`                                       |
| `handoff-guard`   | `handoff-resume`            | 发现 active 交接，注入接手指路      | `handoff_file` / `handoff_from_session_id` / `active_handoff_count`                      |
| `handoff-guard`   | `block`                     | 拦截自动压缩，要求先写交接         | 无附加字段                                                                               |
| `handoff-guard`   | `release-overflow`          | 水位过高，溢出恢复型压缩放行       | 无附加字段                                                                               |
| `context-meter` | `observe`                  | 正常记录上下文水位水位             | `context_tokens` / `context_window_tokens` / `context_window_source` / `context_percent` |
| `context-meter` | `warn`                     | 达到提醒水位                       | `context_percent`                                                                        |
| `context-meter` | `handoff`                  | 达到硬门且无交接                   | `context_percent`                                                                        |
| `context-meter` | `handoff-hold`             | 达到硬门但已有交接，放行           | `context_percent`                                                                        |
| `context-meter` | `no-usage`                 | transcript 读不到用量，跳过        | 无附加字段                                                                               |
| `subagent-context` | `observe`                | 子代理收尾观测水位                 | `agent_id` / `agent_type` / `context_percent` / `context_tokens` / `context_window_tokens` / `context_window_source` |
| `subagent-context` | `warn`                   | 子代理 60% 水位提醒                | 同上 + `tool_name`（PreToolUse 时）                                                     |
| `subagent-context` | `converge`               | 子代理 70% 强制收敛 / 收尾提示     | 同上                                                                                    |
| `subagent-context` | `critical`               | 子代理 85% 临界提醒                | 同上                                                                                    |
| `subagent-context` | `deny`                   | 子代理 85% 拒绝扩展类工具          | 同上 + `context_compacted`（发生过自动压缩）                                            |
| `subagent-context` | `stop-block`             | 子代理收尾拦截，要求结构化答复     | `agent_id` / `agent_type` / `context_percent` / `context_compacted`                     |
| `subagent-context` | `stop-allow`             | 子代理收尾已拦截过，放行           | 同上                                                                                    |

`context_window_source` 取值：`config` / `model-map` / `model-table` / `model-marker` / `env-alias` / `auto-compact` / `default`。

## host CLI 事件

| hook                      | action                               | 含义                                    |
| ------------------------- | ------------------------------------ | --------------------------------------- |
| `lint-post` / `lint-stop` | `pass`                               | 检查通过或只有建议                      |
| `lint-post` / `lint-stop` | `red`                                | 有必须修的问题，提醒                    |
| `lint-post` / `lint-stop` | `warn`                               | 只有警告                                |
| `lint-post` / `lint-stop` | `block`                              | 有必须修的问题，拦截                    |
| `lint-post` / `lint-stop` | `infra`                              | 规则引擎或环境异常                      |
| `commit-gate`             | `pass` / `remind` / `deny` / `infra` | 提交门通过 / 提醒 / 拦截 / 基础设施异常 |
| `test-signal`             | `signal`                             | 测试结果信号                            |

lint 记录字段：`stack` / `file_path` / `error_count` / `warning_count` / `rule_ids`。commit 记录字段：`command` / `reason` / `error_count` / `warning_count` / `rule_ids`。test-signal 字段：`test_runner` / `passed_test_count` / `failed_test_count` / `test_command`。

## 守卫状态

`sessions/<YYYYMMDDHHMMSS>-<session_id>/guardian-state.json`：

| 字段                 | 含义                                                                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `updated_at`         | 最后写入时间，超过 24 小时视为过期                                                                                                        |
| `session_id`         | 本会话标识（目录归属按内容认领的依据）                                                                                                    |
| `failure_signatures` | 失败签名表，键为归一化签名，值含 `failure_count` / `warned_count` / `display_text` / `last_seen_at`                                       |
| `changed_files`      | 本会话改动过的项目内相对路径                                                                                                              |
| `last_prompt`        | 最后一条用户指令的前 200 字符                                                                                                             |
| `context`            | 上下文水位状态，含 `context_percent` / `model` / `context_window_tokens` / `context_window_source` / `warned` / `handoff` / `compact_blocked` |

`guardian-last-session-summary.json`：`updated_at` / `session_id` / `last_prompt` / `changed_files`。

`guardian-file-changes.jsonl`：一行一次改动，字段 `timestamp` / `session_id` / `file_path` / `tool`。

`guardian-lease-state.json`：键为租约键（`delivery:<id>`），值含 `by`（持有会话）/ `since` / `renewed` / `fence`（代数，过期接管 +1）。

## 交接审计

`<项目根>/.claude/logs/handoff/<delivery|adhoc>/events.jsonl`，一行一事件。

| 字段                                                       | 含义                                                                                                                 |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `timestamp`                                                | ISO 8601 时间                                                                                                        |
| `event`                                                    | `validate` / `activate` / `spawn` / `blocked`                                                                       |
| `handoff_file`                                             | 交接文件名                                                                                                           |
| `handoff_status`                                           | `active` / `blocked` / `done` / `superseded`                                                                         |
| `superseded_files`                                         | 本次 validate/activate 收口的其它 active 文件名                                                                       |
| `reason`                                                   | 仅 `spawn-error`                                                                                                     |
| `parent_session_id` / `child_session_id`                   | spawn 的父会话与子会话                                                                                               |
| `validation_errors`                                        | 校验失败明细                                                                                                         |
| `working_directory` / `permission_mode` / `max_budget_usd` | spawn 运行参数                                                                                                       |

## 旧记录兼容

查看器读旧记录时按下表映射，写入端只写全称。

| 旧字段                                  | 现字段                              |
| --------------------------------------- | ----------------------------------- |
| `ts`                                    | `timestamp`                         |
| `sid`                                   | `session_id`                        |
| `file`                                  | `file_path`                         |
| `sig`                                   | `failure_command` + `failure_error` |
| `count`（loop-sentinel / error-triage） | `failure_count`                     |
| `sigs`                                  | `failure_signature_count`           |
| `pct`                                   | `context_percent`                   |
| `tokens`                                | `context_tokens`                    |
| `window`                                | `context_window_tokens`             |
| `windowSource`                          | `context_window_source`             |
| `handoffFrom`                           | `handoff_from_session_id`           |
| `red`                                   | `error_count`                       |
| `warn`                                  | `warning_count`                     |
| `rules`                                 | `rule_ids`                          |

## 查看

hook 流水在驾驶舱查看：`/dashboard` 启动项目驾驶舱，开「Hooks / 门禁流水」页（事件列表、会话、时间范围、分级汇总）。
