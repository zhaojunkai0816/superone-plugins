#!/usr/bin/env python3
"""交付卡确定性对账（delivery_audit）。

读 .claude/delivery/<id>/ 的状态文件与 git 历史，核对结构、提交可达性、
TASKS 进度、SUMMARY 证据指针与 PLAN 文件范围。结论只由固定规则算出，
模型只消费结果，不改判。

用法：python3 delivery_audit.py [<card>] [--root DIR] [--json] [--all]
  <card>    交付卡目录名；省略取最近一张
  --root    项目根；默认从当前目录向上找 .claude/delivery 或 .git
  --json    机器可读输出
  --all     审计全部交付卡

退出码：0 无 ERROR；1 有 ERROR；2 用法错误。
"""

import argparse
import fnmatch
import json
import os
import re
import subprocess
import sys
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import delivery_model  # noqa: E402

CARD_NAME = re.compile(r"^\d{14}(-[a-z0-9][a-z0-9-]*)?$")
STATUS_VALUES = {"active", "blocked", "done"}
INTENT_ADVISORY = ["epic", "feature", "risk", "task", "refs"]
SHA = re.compile(r"\b(?:[0-9a-f]{40}|[0-9a-f]{7,12})\b")
VERDICT = re.compile(r"^(?:PASS|FAIL\(.+\)|SKIP\(.+\))$")
DONE_STATES = {"done", "完成", "已完成", "已合入", "merged", "closed", "pass"}
TASK_TRAILERS = ("Task: {card}", "Delivery: {card}")
ATTACHMENTS_IGNORE = re.compile(r"(^|\n)\s*\.claude/delivery/\*\*/attachments/?\s*(\n|$)")
EVIDENCE_MARKERS = (
    "证据：",
    "证据:",
    "runner",
    "artifacts",
    "DECISIONS.md",
    "PLAN.md",
    "TASKS.md",
    "SKIP(",
)


@dataclass
class Finding:
    """一条审计发现。level 只取 ERROR / WARN。"""

    level: str
    rule: str
    message: str
    hint: str = ""

    def as_dict(self) -> dict[str, str]:
        """转成 JSON 可序列化的字典。"""
        return {"level": self.level, "rule": self.rule, "message": self.message, "hint": self.hint}


@dataclass
class Audit:
    """单张交付卡的审计结果。"""

    card: str
    errors: list[Finding] = field(default_factory=list)
    warnings: list[Finding] = field(default_factory=list)
    stats: dict[str, int] = field(default_factory=dict)
    next: str = ""

    def add(self, level: str, rule: str, message: str, hint: str = "") -> None:
        """追加一条发现。"""
        finding = Finding(level, rule, message, hint)
        (self.errors if level == "ERROR" else self.warnings).append(finding)

    @property
    def verdict(self) -> str:
        """FAIL 有 ERROR；WARN 只有 WARN；否则 PASS。"""
        if self.errors:
            return "FAIL"
        return "WARN" if self.warnings else "PASS"

    def as_dict(self) -> dict[str, object]:
        """转成 JSON 可序列化的字典。"""
        return {
            "card": self.card,
            "verdict": self.verdict,
            "errors": [item.as_dict() for item in self.errors],
            "warnings": [item.as_dict() for item in self.warnings],
            "stats": self.stats,
            "next": self.next,
        }


def read_text(path: Path) -> str:
    """读文本；读不到返回空串。"""
    try:
        return path.read_text(encoding="utf-8")
    except OSError:
        return ""


def find_root(start: Path) -> Path:
    """从 start 向上找带 .claude/delivery 或 .git 的目录。"""
    current = Path(start).resolve()
    for candidate in [current, *current.parents]:
        if (candidate / ".claude" / "delivery").is_dir() or (candidate / ".git").exists():
            return candidate
    return current


def list_cards(root: Path) -> list[Path]:
    """列出交付卡目录，按名称倒序（时间序）。"""
    delivery = root / ".claude" / "delivery"
    if not delivery.is_dir():
        return []
    return sorted((item for item in delivery.iterdir() if item.is_dir()), key=lambda item: item.name, reverse=True)


def resolve_card(root: Path, raw: str) -> Path | None:
    """把用户输入解析成交付卡目录；找不到返回 None。"""
    if not raw:
        cards = list_cards(root)
        return cards[0] if cards else None
    candidate = Path(raw)
    if not candidate.is_absolute():
        candidate = (root / raw) if "/" in raw or os.sep in raw else (root / ".claude" / "delivery" / raw)
    return candidate if candidate.is_dir() else None


def git(root: Path, args: Sequence[str]) -> tuple[bool, str]:
    """执行 git，返回 (成功, stdout)；失败或 git 缺失返回 (False, "")。"""
    try:
        result = subprocess.run(
            ["git", "-C", str(root), *args],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return False, ""
    return result.returncode == 0, result.stdout.strip()


def git_available(root: Path) -> bool:
    """判断 git 是否可用且 root 在仓库内。"""
    ok, _ = git(root, ["rev-parse", "--show-toplevel"])
    return ok


def parse_frontmatter(text: str) -> dict[str, object] | None:
    """解析 markdown 顶层 frontmatter；支持标量、内联列表与块列表。"""
    lines = text.lstrip("﻿").splitlines()
    if not lines or lines[0].strip() != "---":
        return None
    end = next((index for index in range(1, len(lines)) if lines[index].strip() == "---"), None)
    if end is None:
        return None
    meta: dict[str, object] = {}
    index = 1
    while index < end:
        match = re.match(r"^([A-Za-z0-9_-]+):\s*(.*)$", lines[index])
        if not match:
            index += 1
            continue
        key, value = match.group(1), match.group(2).strip()
        if value.startswith("[") and value.endswith("]"):
            meta[key] = [item.strip().strip("'\"") for item in value[1:-1].split(",") if item.strip()]
        elif value:
            meta[key] = value.strip("'\"")
        else:
            items: list[str] = []
            probe = index + 1
            while probe < end:
                item = re.match(r"^\s+-\s*(.+)$", lines[probe])
                if not item:
                    break
                items.append(item.group(1).strip().strip("'\""))
                probe += 1
            meta[key] = items
            index = probe
            continue
        index += 1
    return meta


def split_row(line: str) -> list[str]:
    """拆一行 markdown 表格。"""
    body = line.strip()
    if body.startswith("|"):
        body = body[1:]
    if body.endswith("|"):
        body = body[:-1]
    return [cell.strip() for cell in body.split("|")]


def parse_table(text: str) -> list[dict[str, str]]:
    """解析第一张 markdown 表格，返回按表头映射的行。"""
    lines = text.splitlines()
    for index, line in enumerate(lines):
        if not line.strip().startswith("|") or index + 1 >= len(lines):
            continue
        separator = lines[index + 1].strip()
        if not re.match(r"^\|?[\s:-]+\|[\s:|-]*$", separator):
            continue
        headers = split_row(line)
        rows: list[dict[str, str]] = []
        probe = index + 2
        while probe < len(lines) and lines[probe].strip().startswith("|"):
            cells = split_row(lines[probe])
            rows.append({headers[pos]: cells[pos] if pos < len(cells) else "" for pos in range(len(headers))})
            probe += 1
        return rows
    return []


def pick_column(headers: Sequence[str], names: Sequence[str]) -> str | None:
    """按关键词找表头列名。"""
    for header in headers:
        lowered = header.lower()
        if any(name in lowered for name in names):
            return header
    return None


def clean(cell: str | None) -> str:
    """去掉单元格里的反引号、加粗与首尾空白。"""
    return (cell or "").replace("`", "").replace("**", "").strip()


def extract_shas(text: str) -> list[str]:
    """提取文本里的短 sha / 完整 sha，保持出现顺序并去重。"""
    seen: list[str] = []
    for match in SHA.finditer(text or ""):
        value = match.group(0)
        if value not in seen:
            seen.append(value)
    return seen


def section_text(text: str, title: str) -> str:
    """取 `# 标题` 到下一个同级或更高级标题之间的正文。"""
    lines = text.splitlines()
    start = None
    level = 0
    for index, line in enumerate(lines):
        match = re.match(r"^(#{1,6})\s*(.+?)\s*$", line)
        if match and match.group(2) == title:
            start = index + 1
            level = len(match.group(1))
            break
    if start is None:
        return ""
    collected: list[str] = []
    for line in lines[start:]:
        match = re.match(r"^(#{1,6})\s+", line)
        if match and len(match.group(1)) <= level:
            break
        collected.append(line)
    return "\n".join(collected)


def parse_plan_scope(text: str) -> list[str]:
    """取 PLAN「文件范围」节里的路径与 glob。"""
    body = section_text(text, "文件范围")
    scope: list[str] = []
    for line in body.splitlines():
        tokens = re.findall(r"`([^`]+)`", line)
        if not tokens:
            tokens = [line.strip().lstrip("-* ").strip()]
        for token in tokens:
            token = token.strip().strip("'\"").lstrip("./")
            if token and " " not in token and ("/" in token or "." in token):
                scope.append(token)
    return scope


def in_scope(path: str, scope: Sequence[str]) -> bool:
    """判断文件是否落在 PLAN 声明的范围里。"""
    for pattern in scope:
        if fnmatch.fnmatch(path, pattern):
            return True
        if not any(char in pattern for char in "*?[") and path.startswith(pattern.rstrip("/") + "/"):
            return True
    return False


def attachments_ignored(root: Path) -> bool:
    """项目 .gitignore 是否排除交付附件目录。"""
    ignore = root / ".gitignore"
    if not ignore.is_file():
        return not (root / ".git").exists()
    return bool(ATTACHMENTS_IGNORE.search(read_text(ignore)))


def commit_reachable(root: Path, sha: str) -> tuple[bool, str]:
    """判断提交对象存在且被 HEAD 或任一分支包含。"""
    ok, _ = git(root, ["cat-file", "-e", f"{sha}^{{commit}}"])
    if not ok:
        return False, "提交对象不存在"
    ok, _ = git(root, ["merge-base", "--is-ancestor", sha, "HEAD"])
    if ok:
        return True, "HEAD 可达"
    ok, branches = git(root, ["branch", "-a", "--contains", sha])
    if ok and branches:
        return True, "分支可达"
    return False, "不在任何分支上"


def audit_tasks(audit: Audit, card: Path, root: Path) -> list[str]:
    """核对 TASKS 表，返回表内提交 sha。"""
    tasks = card / "TASKS.md"
    if not tasks.is_file():
        return []
    rows = parse_table(read_text(tasks))
    if not rows:
        audit.add(
            "WARN",
            "tasks-no-table",
            "TASKS.md 没找到表格",
            "按模板补单元/状态/提交 sha/门控 verdict/证据路径列。",
        )
        return []
    headers = list(rows[0].keys())
    unit_col = pick_column(headers, ("单元", "unit"))
    status_col = pick_column(headers, ("状态", "status"))
    sha_col = pick_column(headers, ("提交", "commit", "sha"))
    verdict_col = pick_column(headers, ("门控", "verdict"))
    evidence_col = pick_column(headers, ("证据", "evidence"))
    if not unit_col or not status_col:
        audit.add("WARN", "tasks-header", "TASKS 表缺单元或状态列", "表头补「单元」「状态」，其余列按模板。")
    shas: list[str] = []
    for row in rows:
        audit.stats["units"] += 1
        unit = clean(row.get(unit_col or "", "")) or "?"
        state = clean(row.get(status_col or "", "")).lower()
        verdict = clean(row.get(verdict_col or "", ""))
        if state in DONE_STATES:
            found = extract_shas(row.get(sha_col or "", ""))
            if not found:
                audit.add(
                    "ERROR",
                    "tasks-sha-missing",
                    f"单元「{unit}」已标完成但没有提交 sha",
                    "补提交 sha；没提交就不能标完成。",
                )
            else:
                shas.extend(found)
            if not VERDICT.match(verdict):
                audit.add(
                    "ERROR",
                    "tasks-verdict-invalid",
                    f"单元「{unit}」门控 verdict 缺失或非法：{verdict or '空'}",
                    "门控结论只能是 PASS / FAIL(原因) / SKIP(原因)。",
                )
            if "SKIP(未验" in verdict:
                audit.add(
                    "WARN",
                    "tasks-skip-unverified",
                    f"单元「{unit}」有未验证的跳过项",
                    "降级交付由用户确认；未确认前不宣称交付。",
                )
        else:
            audit.stats["open_units"] += 1
            if not state:
                audit.add("WARN", "tasks-status-empty", "TASKS 有一行没写状态", "补状态，别让进度悬空。")
        if evidence_col:
            for token in re.findall(r"`([^`]+)`", row.get(evidence_col, "")) or [clean(row.get(evidence_col, ""))]:
                token = token.strip()
                if not token or token in {"-", "—", "无"}:
                    continue
                if not (root / token).exists() and not (card / token).exists():
                    audit.add("WARN", "tasks-evidence-missing", f"证据路径不存在：{token}", "补证据或改指针。")
    return shas


def audit_summary(audit: Audit, card: Path, root: Path) -> list[str]:
    """核对 SUMMARY 证据指针，返回声明的提交 sha。"""
    summary = card / "SUMMARY.md"
    if not summary.is_file():
        return []
    text = read_text(summary)
    meta = parse_frontmatter(text)
    shas: list[str] = []
    if meta is None:
        audit.add("WARN", "summary-frontmatter", "SUMMARY.md 缺 frontmatter", "补 commits: [<sha>, ...]。")
    else:
        commits = meta.get("commits")
        if isinstance(commits, list):
            shas.extend(str(item) for item in commits)
        elif commits:
            shas.extend(extract_shas(str(commits)))
    shas.extend(extract_shas(section_text(text, "提交")))
    warned = 0
    for name in ("门禁", "测试"):
        body = section_text(text, name)
        for line in body.splitlines():
            claim = line.strip()
            if not claim or claim.startswith("#"):
                continue
            if not re.search(r"PASS|FAIL|SKIP|通过|失败|覆盖率|检出率|\d", claim):
                continue
            if any(marker in claim for marker in EVIDENCE_MARKERS) or extract_shas(claim):
                continue
            warned += 1
            if warned <= 5:
                audit.add(
                    "WARN",
                    "summary-evidence-missing",
                    f"SUMMARY「{name}」有结论或数字但没证据指针：{claim}",
                    "补（证据：runner 命令 / 结果文件 / commit / DECISIONS 行）。",
                )
    return shas


def xml_attr(tag: str, name: str) -> int:
    """取 XML 标签的数字属性；缺失按 0。"""
    match = re.search(rf'\b{name}="(\d+)"', tag)
    return int(match.group(1)) if match else 0


def parse_junit_totals(card: Path) -> dict[str, int] | None:
    """从 attachments 下的 JUnit XML 汇总用例数；没有可解析文件返回 None。"""
    attachments = card / "attachments"
    if not attachments.is_dir():
        return None
    totals = {"tests": 0, "failures": 0, "errors": 0, "skipped": 0}
    parsed = False
    for path in sorted(attachments.rglob("*.xml")):
        text = read_text(path)
        suites_root = re.search(r"<testsuites\b[^>]*>", text)
        if suites_root:
            tag = suites_root.group(0)
            parsed = True
            for key in totals:
                totals[key] += xml_attr(tag, key)
            continue
        suite = re.search(r"<testsuite\b[^>]*>", text)
        if suite:
            tag = suite.group(0)
            parsed = True
            for key in totals:
                totals[key] += xml_attr(tag, key)
    return totals if parsed else None


def claimed_test_counts(text: str) -> dict[str, int]:
    """取 SUMMARY「测试」节声明的用例 / 通过 / 失败数。"""
    section = section_text(text, "测试")
    claims: dict[str, int] = {}
    for key, label in (("tests", "用例"), ("passed", "通过"), ("failed", "失败"), ("skipped", "跳过")):
        match = re.search(rf"{label}\s*[:：]?\s*(\d+)", section)
        if match:
            claims[key] = int(match.group(1))
    return claims


def audit_test_counts(audit: Audit, card: Path) -> None:
    """JUnit 结果文件可解析时，核对 SUMMARY 的测试计数。"""
    summary = card / "SUMMARY.md"
    if not summary.is_file():
        return
    claims = claimed_test_counts(read_text(summary))
    if not claims:
        return
    totals = parse_junit_totals(card)
    if totals is None:
        return
    if "tests" in claims and claims["tests"] != totals["tests"]:
        audit.add(
            "WARN",
            "test-count-mismatch",
            f"SUMMARY 声明用例 {claims['tests']}，JUnit 结果文件是 {totals['tests']}",
            "从结果文件重算计数，别手敲。",
        )
    passed = totals["tests"] - totals["failures"] - totals["errors"] - totals["skipped"]
    if "passed" in claims and claims["passed"] != passed:
        audit.add(
            "WARN",
            "test-count-mismatch",
            f"SUMMARY 声明通过 {claims['passed']}，JUnit 结果文件算得 {passed}",
            "从结果文件重算计数，别手敲。",
        )
    failed = totals["failures"] + totals["errors"]
    if "failed" in claims and claims["failed"] != failed:
        audit.add(
            "WARN",
            "test-count-mismatch",
            f"SUMMARY 声明失败 {claims['failed']}，JUnit 结果文件算得 {failed}",
            "从结果文件重算计数，别手敲。",
        )


def audit_trailer(audit: Audit, card: Path, root: Path) -> None:
    """核对改动交付卡的提交是否带 Task trailer。"""
    try:
        relative = card.relative_to(root).as_posix()
    except ValueError:
        audit.add("WARN", "card-outside-root", "交付卡不在项目根内", "用 --root 指向真正的项目根。")
        return
    ok, output = git(root, ["log", "--all", "-n", "200", "--format=%H%x1f%B%x1e", "--", relative])
    if not ok:
        return
    records = [record.strip("\n") for record in output.split("\x1e") if record.strip()]
    if not records:
        audit.add("WARN", "card-untracked", "交付卡没有入库提交", "确认是否需要把交付卡纳入 git。")
        return
    expected = [trailer.format(card=card.name) for trailer in TASK_TRAILERS]
    for record in records:
        commit, _, body = record.partition("\x1f")
        if not any(re.search(rf"(?m)^{re.escape(item)}\s*$", body) for item in expected):
            audit.add(
                "ERROR",
                "commit-trailer-missing",
                f"提交 {commit[:12]} 改了交付卡但没有 `Task: {card.name}` 或 `Delivery: {card.name}` trailer",
                "补 trailer 后 amend（未 push 时）；已 push 的在新提交说明里补记。",
            )


def audit_scope(audit: Audit, card: Path, root: Path, shas: Sequence[str]) -> None:
    """核对提交改动是否落在 PLAN 声明的文件范围内。"""
    plan = card / "PLAN.md"
    summary = card / "SUMMARY.md"
    if not plan.is_file() or not summary.is_file() or not shas:
        return
    scope = parse_plan_scope(read_text(plan))
    if not scope:
        audit.add(
            "WARN",
            "plan-scope-missing",
            "PLAN 没有「文件范围」节，diff 未对账",
            "补 `## 文件范围`，每行列路径或 glob。",
        )
        return
    changed = set()
    for sha in shas:
        ok, output = git(root, ["show", "--name-only", "--format=", sha])
        if not ok:
            continue
        changed.update(line.strip() for line in output.splitlines() if line.strip())
    code_changes = sorted(item for item in changed if not item.startswith(".claude/"))
    outside = [item for item in code_changes if not in_scope(item, scope)]
    if outside:
        preview = "、".join(outside[:8])
        audit.add(
            "WARN",
            "diff-outside-plan",
            f"提交改动超出 PLAN 文件范围：{preview}",
            "把范围外改动写进 SUMMARY 的「偏离」节，或回 PLAN 补范围。",
        )


def audit_staleness(audit: Audit, card: Path) -> None:
    """SUMMARY 早于 PLAN / TASKS / DESIGN 时提示未回写。"""
    summary = card / "SUMMARY.md"
    if not summary.is_file():
        return
    summary_time = summary.stat().st_mtime
    for name in ("PLAN.md", "TASKS.md", "DESIGN.md"):
        peer = card / name
        if peer.is_file() and peer.stat().st_mtime > summary_time:
            audit.add("WARN", "summary-stale", f"SUMMARY 早于 {name}", "收尾改动后重写 SUMMARY，别拿旧结论交付。")


def audit_item_scope(audit: Audit, card: Path, root: Path, data: dict[str, object]) -> None:
    """按工作项声明的 scope 核对提交改动。"""
    items = data.get("items")
    if not isinstance(items, list):
        return
    for item in items:
        if not isinstance(item, dict):
            continue
        scope = item.get("scope")
        commit = item.get("commit")
        if not isinstance(scope, list) or not scope or not isinstance(commit, str) or not commit:
            continue
        ok, output = git(root, ["show", "--name-only", "--format=", commit])
        if not ok:
            continue
        changed = [line.strip() for line in output.splitlines() if line.strip() and not line.startswith(".claude/")]
        outside = [path for path in changed if not in_scope(path, [str(value) for value in scope])]
        if outside:
            audit.add(
                "WARN",
                "item-scope",
                f"工作项 {item.get('sequence')} 的提交改动超出 scope：{'、'.join(outside[:8])}",
                "补 scope 或在 description / DECISIONS 说明偏离。",
            )


def audit_json_card(root: Path, card: Path, has_git: bool) -> Audit:
    """按 delivery.json 契约审计一张新格式卡。"""
    audit = Audit(card.name, stats={"commits": 0, "units": 0, "open_units": 0})
    try:
        data = delivery_model.load_card(card / "delivery.json")
    except ValueError as error:
        audit.add("ERROR", "delivery-json", str(error), "修 JSON 后重跑。")
        audit.next = "先修 delivery.json，再重跑 /superteam:status"
        return audit
    if data is None:
        audit.add("ERROR", "delivery-json", "delivery.json 不见了", "重新生成。")
        audit.next = "先修 delivery.json，再重跑 /superteam:status"
        return audit
    for issue in delivery_model.validate_card(data, card, root):
        audit.add(issue.level, issue.rule, issue.message, issue.hint)
    items = data.get("items") if isinstance(data.get("items"), list) else []
    audit.stats["units"] = len(items)
    audit.stats["open_units"] = sum(
        1 for item in items if isinstance(item, dict) and item.get("status") in {"todo", "in_progress", "blocked"}
    )
    commits: list[str] = []
    for item in items:
        if isinstance(item, dict) and item.get("commit") and item["commit"] not in commits:
            commits.append(str(item["commit"]))
    proof = data.get("proof") if isinstance(data.get("proof"), dict) else {}
    if proof.get("commit") and proof["commit"] not in commits:
        commits.append(str(proof["commit"]))
    audit.stats["commits"] = len(commits)

    tasks = card / "TASKS.md"
    expected = delivery_model.render_tasks(data)
    if not tasks.is_file():
        audit.add("WARN", "tasks-missing", "缺 TASKS.md 人读视图", "跑 delivery_state.py render <directory>。")
    else:
        try:
            current = tasks.read_text(encoding="utf-8")
        except OSError:
            current = ""
        if current != expected:
            audit.add(
                "WARN",
                "tasks-stale",
                "TASKS.md 与 delivery.json 不一致",
                "跑 delivery_state.py render <directory>。",
            )

    if has_git:
        audit_trailer(audit, card, root)
        audit_item_scope(audit, card, root, data)
    else:
        audit.add(
            "WARN",
            "git-unavailable",
            "当前目录不在 git 仓库内，跳过提交相关检查",
            "在项目根运行，或先 git init。",
        )

    if audit.errors:
        audit.next = "先修复上面的 ERROR，再重跑 /superteam:status"
    elif data.get("status") == "done":
        audit.next = "无待办；有新工作就开新交付卡"
    else:
        audit.next = f"/superteam:director 继续 {card.name}"
    return audit


def audit_card(root: Path, card: Path, has_git: bool) -> Audit:
    """审计一张交付卡。"""
    if (card / "delivery.json").is_file():
        return audit_json_card(root, card, has_git)
    audit = Audit(card.name, stats={"commits": 0, "units": 0, "open_units": 0})
    if not CARD_NAME.match(card.name):
        audit.add(
            "ERROR",
            "card-name",
            f"目录名不是 14 位时间戳开头：{card.name}",
            "改成 YYYYMMDDHHmmss-短名。",
        )
    intent = card / "INTENT.md"
    status = ""
    if not intent.is_file():
        audit.add("ERROR", "intent-missing", "缺 INTENT.md", "先写目标/范围/非目标/约束与 title/status 文头。")
    else:
        meta = parse_frontmatter(read_text(intent))
        if meta is None:
            audit.add("ERROR", "intent-frontmatter", "INTENT.md 缺 frontmatter", "补 title 与 status。")
        else:
            if not meta.get("title"):
                audit.add("ERROR", "intent-title", "INTENT 文头缺 title", "补 title。")
            status = str(meta.get("status", "")).strip()
            if status not in STATUS_VALUES:
                audit.add(
                    "ERROR",
                    "intent-status",
                    f"INTENT status 缺失或非法：{status or '空'}",
                    "status 只能是 active / blocked / done。",
                )
            missing = [key for key in INTENT_ADVISORY if key not in meta]
            if missing:
                audit.add(
                    "WARN",
                    "intent-advisory",
                    f"INTENT 文头建议补全：{' / '.join(missing)}",
                    "状态恢复与反查依赖这些键。",
                )
    has_plan = (card / "PLAN.md").is_file()
    has_summary = (card / "SUMMARY.md").is_file()
    has_tasks = (card / "TASKS.md").is_file()
    if (has_summary or has_tasks) and not has_plan:
        audit.add(
            "ERROR",
            "plan-required",
            "有 SUMMARY 或 TASKS 但没有 PLAN",
            "先补 PLAN（单元拆分/文件范围/验收标准）。",
        )
    if status == "done" and has_plan and not has_summary:
        audit.add(
            "ERROR",
            "summary-required",
            "INTENT 标 done 但缺 SUMMARY",
            "代码交付必须写 SUMMARY，标 done 前先对账。",
        )
    if status == "done" and not has_plan and not has_summary:
        audit.add(
            "WARN",
            "done-design-only",
            "标 done 但没有 PLAN / SUMMARY",
            "确认是否仅需求设计交付；不是就补齐。",
        )
    attachments = card / "attachments"
    if attachments.is_dir():
        if has_git:
            relative = attachments.relative_to(root).as_posix()
            ok, tracked = git(root, ["ls-files", "--", relative])
            if ok and tracked:
                audit.add(
                    "ERROR",
                    "attachments-tracked",
                    "attachments/ 里的证据已入库",
                    "从 git 移除；证据走 CI artifacts 或本地保留。",
                )
        if not attachments_ignored(root):
            audit.add(
                "WARN",
                "attachments-ignored",
                "项目 .gitignore 未排除 attachments/",
                "加一行 .claude/delivery/**/attachments/。",
            )
    if not has_git:
        audit.add(
            "WARN",
            "git-unavailable",
            "当前目录不在 git 仓库内，跳过提交相关检查",
            "在项目根运行，或先 git init。",
        )
        audit.next = "先修 git 环境，再重跑 /superteam:status"
        return audit
    task_shas = audit_tasks(audit, card, root)
    summary_shas = audit_summary(audit, card, root)
    audit_test_counts(audit, card)
    shas: list[str] = []
    for value in [*summary_shas, *task_shas]:
        if value not in shas:
            shas.append(value)
    audit.stats["commits"] = len(shas)
    for sha in shas:
        reachable, reason = commit_reachable(root, sha)
        if not reachable:
            audit.add(
                "ERROR",
                "commit-unreachable",
                f"提交 {sha} 不可达：{reason}",
                "确认提交是否已合入；没合入就补合入，写错就改指针。",
            )
    audit_trailer(audit, card, root)
    audit_scope(audit, card, root, shas)
    audit_staleness(audit, card)
    if audit.errors:
        audit.next = "先修复上面的 ERROR，再重跑 /superteam:status"
    elif status == "done":
        audit.next = "无待办；有新工作就开新交付卡"
    else:
        audit.next = f"/superteam:director 继续 {card.name}"
    return audit


def render(audit: Audit) -> str:
    """渲染人类可读的审计报告。"""
    lines = [
        f"[{audit.verdict}] 交付卡 {audit.card}：{len(audit.errors)} 项 ERROR，{len(audit.warnings)} 项 WARN",
    ]
    if audit.errors:
        lines.extend(["", "阻断"])
        for item in audit.errors:
            lines.append(f"  [ERROR] {item.rule}  {item.message}")
            if item.hint:
                lines.append(f"    修法：{item.hint}")
    if audit.warnings:
        lines.extend(["", "待确认"])
        for item in audit.warnings:
            lines.append(f"  [WARN] {item.rule}  {item.message}")
            if item.hint:
                lines.append(f"    修法：{item.hint}")
    lines.append("")
    lines.append(
        f"统计：提交 {audit.stats.get('commits', 0)} / 工作项 {audit.stats.get('units', 0)}"
        f" / 未完成 {audit.stats.get('open_units', 0)}"
    )
    lines.append(f"下一步：{audit.next}")
    return "\n".join(lines)


def pick_next(audits: Sequence[Audit]) -> str:
    """多卡审计时选最该先处理的一条下一步。"""
    for audit in audits:
        if audit.errors:
            return audit.next
    for audit in audits:
        if not audit.next.startswith("无待办"):
            return audit.next
    return audits[0].next if audits else "/superteam:director <任务>"


def build_result(root: Path, audits: Sequence[Audit]) -> dict[str, object]:
    """汇总多张卡的审计结果。"""
    if any(item.errors for item in audits):
        verdict = "FAIL"
    elif any(item.warnings for item in audits):
        verdict = "WARN"
    else:
        verdict = "PASS"
    return {
        "root": str(root),
        "verdict": verdict,
        "cards": [item.as_dict() for item in audits],
        "next": pick_next(audits),
    }


def main(argv: Sequence[str] | None = None) -> int:
    """命令行入口。"""
    parser = argparse.ArgumentParser(description="交付卡确定性对账")
    parser.add_argument("card", nargs="?", help="交付卡目录名；省略取最近一张")
    parser.add_argument("--root", default="", help="项目根；默认从当前目录向上找")
    parser.add_argument("--json", action="store_true", help="机器可读输出")
    parser.add_argument("--all", action="store_true", help="审计全部交付卡")
    args = parser.parse_args(argv)
    root = Path(args.root).resolve() if args.root else find_root(Path.cwd())
    if not root.is_dir():
        print(f"[FAIL] --root 不是目录：{root}", file=sys.stderr)
        print("修法：传项目根目录。", file=sys.stderr)
        return 2
    cards = list_cards(root)
    if not cards:
        result = {"root": str(root), "verdict": "PASS", "cards": [], "next": "/superteam:director <任务>"}
        if args.json:
            print(json.dumps(result, ensure_ascii=False, indent=2))
        else:
            print(f"[PASS] {root} 下还没有交付卡")
            print("下一步：/superteam:director <任务>")
        return 0
    has_git = git_available(root)
    if args.all:
        targets = cards
    else:
        target = resolve_card(root, args.card or "")
        if target is None:
            print(f"[FAIL] 找不到交付卡：{args.card}", file=sys.stderr)
            print("修法：跑 --all 看全部卡，或传 14 位时间戳开头的目录名。", file=sys.stderr)
            return 2
        targets = [target]
    audits = [audit_card(root, card, has_git) for card in targets]
    result = build_result(root, audits)
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print("\n\n".join(render(item) for item in audits))
    return 1 if result["verdict"] == "FAIL" else 0


if __name__ == "__main__":
    sys.exit(main())
