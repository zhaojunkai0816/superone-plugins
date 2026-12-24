---
description: "当用户问交付做到哪了、查进度、看还有哪些工作项没做、下一步该跑什么，或新会话要续接一次交付时使用。只读，不改任何文件。"
argument-hint: '<交付卡 id / 任务标识 / 留空看最近一张卡>'
allowed-tools: Bash, Read, Glob, Grep
---

# /superteam:status

只读查一张交付卡的进度与对账结论，最后给一条可直接粘贴的下一步命令。不加载交付流 skill，不写盘，不改状态。

## 定位交付卡

把 `$ARGUMENTS` 当自由文本：取其中的交付卡 id（14 位时间戳开头）或 `task` 标识；为空取最近一张卡。先看目录：

```bash
ls -1 .claude/delivery 2>/dev/null | tail -n 20
```

新卡到 `delivery.json` 的 `task` 找卡；老卡到 `INTENT.md` 的 `task:` 找。没有交付卡就说「还没有交付卡」，下一步给 `/superteam:director <任务>`，结束。

## 跑确定性对账

按 `python3` → `python` → `py` 顺序探测，第一个能跑 `--version` 的执行：

```bash
for py in python3 python py; do
  if command -v "$py" >/dev/null 2>&1 && "$py" --version >/dev/null 2>&1; then
    "$py" "${CLAUDE_PLUGIN_ROOT}/scripts/delivery_audit.py" "<卡 id>" --json
    break
  fi
done
```

脚本缺失、解释器全不可用或退出 2 时，退化为只读盘点：INTENT / PLAN / delivery.json（老卡看 TASKS）/ SUMMARY 是否存在、未完成工作项数、`INTENT.status`。明确标「降级：未跑机检」，不冒充已对账。

有 `delivery.json` 时，再跑同解释器执行 `delivery_state.py show "<卡 id>" --format json`，取工作项进度与相关交接；`INTENT / PLAN / DESIGN / DECISIONS / SUMMARY` 是交付核心文档，审计只核执行状态，不改写它们。

## 汇报

结论先行，按三段说：

1. 在哪：卡 id、INTENT status、已完成 / 总工作项、声明的提交数。
2. 卡在哪：逐条列 ERROR 与 WARN，各带规则名与修法；没有就写「无」。
3. 下一步：优先用 JSON 的 `next` 字段；为空或降级时按下面兜底。

下一步按审计结论选：

- 有 ERROR：先修 ERROR，再跑 `/superteam:status <卡 id>`。
- 有未完成工作项：`/superteam:director 继续 <task 标识>`。
- 无 PLAN、无 delivery.json（老卡无 TASKS）：`/superteam:director 继续 <task 标识>`。
- status 为 done 且无 ERROR：无待办；有新工作就开新交付卡。

## 边界

- 只读：不改 INTENT.status、不补 delivery.json / TASKS、不提交。
- 不评内容质量：凭证是否可信归审查角色，本命令只核对结构与指针。
- 审计脚本退出码：0 无 ERROR，1 有 ERROR，2 用法错误。
