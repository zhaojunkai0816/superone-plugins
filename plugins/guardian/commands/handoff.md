---
description: "中断或换会话前快速生成交接笔记，并给出新会话可直接粘贴的续做提示词。"
argument-hint: "<一句话说明当前任务或停下原因，可省略>"
allowed-tools: Bash, Read, Edit
---

# 生成交接笔记

用户参数：$ARGUMENTS

按下面五步执行，前四步必须全部完成再向用户汇报。

## 1. 定 slug

参数为空时，用一句话概括本会话在做的事；转成全小写、空格转连字符的短 slug（如 `fix-login-timeout`）。

## 2. 生成骨架

```bash
bash "${CLAUDE_PLUGIN_ROOT}/scripts/handoff.sh" new <slug>
```

脚本会在 `.claude/handoff/` 下建 `handoff-<时间戳>-<slug>.md`，frontmatter 已写好 `status: draft`、`from`、`delivery`（交付链消费方用 `--delivery <id>` 传入），stdout 给出完整路径。只补正文，不要改脚本算出的字段。

## 3. 补全正文

Read 该文件，按本会话真实发生的事替换占位内容，不编造：

- `User ask (verbatim)`：用户原话或关键约束原句，不改写（必填，validate 检查非空）。
- `What is true`：本次讨论已确认的结论、决定与已验证事实（含依据）；代码事实附命令与输出要点，worktree 未提交工作写路径/分支/HEAD。
- `What is done`：实际完成的改动，`path:line` + 验证方式；已提交的给 commit。
- `What is ruled out`：已排除的方向与证据，本轮确实没有排除动作才写 none。
- `Where it broke`：错误签名与出现次数，没有写 none。
- `Next move`：接手第一步的具体动作，给出文件、命令或参数，不写「继续排查」。
- `Do not`：刚浪费预算、下一个会话禁止重复的动作。
- 有后台子代理或长耗时任务才补 `Agents` / `Executions`；跨进程接手的子代理产物没落盘就先落盘。

不要手动改 `status`；下一步的 validate 通过会自动把它从 `draft` 置为 `active`。

## 4. 校验

```bash
bash "${CLAUDE_PLUGIN_ROOT}/scripts/handoff.sh" validate <交接文件>
```

退出码必须为 0；报错按提示改到通过（缺节、节空、仍是 `待填` 占位符、delivery 目录不存在都会被拦）。通过时脚本会把本交接置 `active`，并把其它 `active` 交接收口为 `superseded`，stdout 会点名被收口的文件。

## 5. 输出续做提示词

```bash
bash "${CLAUDE_PLUGIN_ROOT}/scripts/handoff.sh" prompt <交接文件>
```

把 stdout 原样放进代码块给用户，附一句：新开会话粘贴即可，guardian 会在会话启动时自动指路。

用户明确说「直接拉起 / 开新会话继续」时，改跑 `bash "${CLAUDE_PLUGIN_ROOT}/scripts/handoff.sh" spawn <交接文件>`，不要同时再输出提示词；否则不要自动拉起。
