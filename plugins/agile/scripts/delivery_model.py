#!/usr/bin/env python3
"""交付执行跟踪模型：字段常量、读取、校验与渲染。

`delivery.json` 只跟踪执行状态（工作项、门控、提交、凭证）；交付核心文档是
INTENT / PLAN / DESIGN / DECISIONS / SUMMARY。本模块只做确定性读写与校验，
不解析 Markdown。`delivery_state.py` 用它写，`delivery_audit.py` 用它查。
"""

from __future__ import annotations

import json
import os
import re
import subprocess
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

SCHEMA_VERSION = 1
DELIVERY_STATUS = ("in_progress", "blocked", "done")
ITEM_STATUS = ("todo", "in_progress", "done", "blocked", "skipped")
ITEM_TYPES = ("code", "design", "test", "documentation", "review", "deployment", "verification")
GATE_VALUES = ("pass", "fail", "skip", "not_applicable")
CONFIRMATION_VALUES = ("confirmed", "changed", "not_required")
SENSITIVE_VALUES = (
    "payment",
    "authentication",
    "file_transfer",
    "external_service",
    "database_migration",
    "release_configuration",
    "dependency_upgrade",
    "public_api_change",
)
CODE_GATES = ("compliance", "quality", "test")
OPEN_STATES = {"todo", "in_progress", "blocked"}
CARD_NAME = re.compile(r"^\d{14}(-[a-z0-9][a-z0-9-]*)?$")
COMMIT = re.compile(r"^[0-9a-f]{40}$")
HANDOFF_DELIVERY = re.compile(r"^delivery:\s*(\S+)\s*$", re.MULTILINE)


@dataclass
class Issue:
    """一条校验发现。level 只取 ERROR / WARN。"""

    level: str
    rule: str
    message: str
    hint: str = ""

    def as_dict(self) -> dict[str, str]:
        """转成 JSON 可序列化的字典。"""
        return {"level": self.level, "rule": self.rule, "message": self.message, "hint": self.hint}


def find_root(start: Path) -> Path:
    """从 start 向上找带 .claude/delivery 或 .git 的项目根。"""
    current = Path(start).resolve()
    for candidate in [current, *current.parents]:
        if (candidate / ".claude" / "delivery").is_dir() or (candidate / ".git").exists():
            return candidate
    return current


def card_path(root: Path, directory: str) -> Path:
    """交付卡目录。"""
    return Path(root) / ".claude" / "delivery" / directory


def load_card(path: Path) -> dict[str, Any] | None:
    """读 delivery.json；不存在返回 None，JSON 非法抛 ValueError。"""
    if not path.is_file():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError(f"delivery.json 读取失败：{error}") from error
    if not isinstance(data, dict):
        raise ValueError("delivery.json 顶层必须是对象")
    return data


def save_card(path: Path, data: dict[str, Any]) -> None:
    """原子写 delivery.json（同目录临时文件 + rename）。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(temp, path)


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


def git_tracked(root: Path, path: Path) -> bool:
    """判断路径是否被 git 跟踪；不在仓库内或 git 不可用时返回 False。"""
    try:
        relative = Path(path).resolve().relative_to(Path(root).resolve()).as_posix()
    except ValueError:
        return False
    ok, _ = git(root, ["ls-files", "--error-unmatch", "--", relative])
    return ok


def commit_reachable(root: Path, sha: str) -> tuple[bool, str]:
    """判断完整 sha 的提交对象存在且被 HEAD 或任一分支包含。"""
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


def resolve_reference(root: Path, card: Path, value: str) -> Path | None:
    """把引用解析成真实路径：先卡内，再仓库根；越界或不存在返回 None。"""
    raw = Path(value)
    if raw.is_absolute() or ".." in raw.parts:
        return None
    for base in (Path(card), Path(root)):
        candidate = (base / raw).resolve()
        try:
            candidate.relative_to(base.resolve())
        except ValueError:
            continue
        if candidate.exists():
            return candidate
    return None


def open_items(data: dict[str, Any]) -> list[dict[str, Any]]:
    """交付卡里所有未完成工作项。"""
    items = data.get("items")
    if not isinstance(items, list):
        return []
    return [item for item in items if isinstance(item, dict) and item.get("status") in OPEN_STATES]


def validate_card(data: dict[str, Any], card: Path, root: Path) -> list[Issue]:
    """按 delivery.json 契约校验一张卡，返回 ERROR / WARN 列表。"""
    issues: list[Issue] = []

    def error(rule: str, message: str, hint: str = "") -> None:
        issues.append(Issue("ERROR", rule, message, hint))

    def warn(rule: str, message: str, hint: str = "") -> None:
        issues.append(Issue("WARN", rule, message, hint))

    if data.get("schema") != SCHEMA_VERSION:
        error("schema", f"schema 必须是 {SCHEMA_VERSION}", "按当前契约写 schema: 1。")
    if not (Path(card) / "INTENT.md").is_file():
        error(
            "intent-missing",
            "缺 INTENT.md（交付核心文档）",
            "先写 INTENT（目标/范围/非目标/约束 + 文头）再跟踪执行。",
        )
    if data.get("directory") != card.name:
        error("directory", f"directory={data.get('directory')!r} 与卡目录 {card.name!r} 不一致", "改成卡目录名。")
    status = data.get("status")
    if status not in DELIVERY_STATUS:
        error("delivery-status", f"交付状态非法：{status!r}", "只取 " + " / ".join(DELIVERY_STATUS) + "。")
    if not str(data.get("title") or "").strip():
        error("title", "缺 title", "补交付标题。")

    references = data.get("reference", [])
    if not isinstance(references, list):
        error("reference", "reference 必须是路径数组", '写成 ["docs/..."]。')
    else:
        for value in references:
            if not isinstance(value, str) or not value.strip():
                error("reference", f"reference 含空值或非字符串：{value!r}", "只放非空路径。")
                continue
            resolved = resolve_reference(root, card, value)
            if resolved is None:
                error("reference-missing", f"引用不存在：{value}", "先按卡内相对路径找，再按仓库根找。")
            elif not git_tracked(root, resolved):
                error("reference-untracked", f"引用未被 git 跟踪：{value}", "引用只能指向入库文件。")

    proof = data.get("proof")
    if proof is not None:
        if not isinstance(proof, dict):
            error("proof", "proof 必须是对象", "写 {commit, command, result}。")
        else:
            commit = str(proof.get("commit") or "")
            if commit and not COMMIT.match(commit):
                error("proof-commit", f"proof.commit 不是 40 位完整 sha：{commit}", "存完整 SHA，不存短哈希。")
            elif commit:
                reachable, reason = commit_reachable(root, commit)
                if not reachable:
                    error("proof-commit-unreachable", f"proof.commit 不可达：{commit}（{reason}）", "确认已合入。")
            if proof.get("command") is not None and not isinstance(proof.get("command"), str):
                error("proof-command", "proof.command 必须是字符串", "写可复跑命令。")
            if proof.get("result") is not None and not isinstance(proof.get("result"), str):
                error("proof-result", "proof.result 必须是字符串", "写运行结果摘要。")

    items = data.get("items", [])
    if not isinstance(items, list):
        error("items", "items 必须是数组", "每个工作项一个对象。")
        items = []
    seen: set = set()
    for index, item in enumerate(items, 1):
        if not isinstance(item, dict):
            error("item", f"第 {index} 个工作项不是对象", "改成对象。")
            continue
        sequence = str(item.get("sequence") or "").strip()
        label = sequence or f"#{index}"
        if not sequence:
            error("item-sequence", f"第 {index} 个工作项缺 sequence", "写工作项编号，如 U2c。")
        elif sequence in seen:
            error("item-sequence", f"工作项编号重复：{sequence}", "卡内编号唯一。")
        else:
            seen.add(sequence)
        if not str(item.get("name") or "").strip():
            error("item-name", f"工作项 {label} 缺 name", "补名称。")
        item_type = item.get("type")
        if item_type not in ITEM_TYPES:
            error("item-type", f"工作项 {label} 类型非法：{item_type!r}", "只取 " + " / ".join(ITEM_TYPES) + "。")
        item_status = item.get("status")
        if item_status not in ITEM_STATUS:
            error("item-status", f"工作项 {label} 状态非法：{item_status!r}", "只取 " + " / ".join(ITEM_STATUS) + "。")
            item_status = ""
        commit = str(item.get("commit") or "")
        if commit and not COMMIT.match(commit):
            error("item-commit", f"工作项 {label} 的 commit 不是 40 位完整 sha：{commit}", "存完整 SHA。")
        elif commit:
            reachable, reason = commit_reachable(root, commit)
            if not reachable:
                error(
                    "item-commit-unreachable",
                    f"工作项 {label} 的 commit 不可达：{commit}（{reason}）",
                    "确认已合入。",
                )
        if item_status == "done" and item_type == "code" and not commit:
            error("item-commit", f"代码工作项 {label} 已 done 但缺 commit", "补集成提交的完整 SHA。")
        gates = item.get("gates", {})
        if not isinstance(gates, dict):
            error("item-gates", f"工作项 {label} 的 gates 必须是对象", "写成 {compliance: pass, ...}。")
            gates = {}
        for name, value in gates.items():
            if value not in GATE_VALUES:
                error(
                    "item-gates",
                    f"工作项 {label} 门控 {name} 值非法：{value!r}",
                    "只取 " + " / ".join(GATE_VALUES) + "。",
                )
        if item_status == "done":
            required = CODE_GATES if item_type == "code" else (tuple(gates) or CODE_GATES)
            missing = [name for name in required if name not in gates]
            if missing:
                error("item-gates", f"工作项 {label} 已 done 但缺门控：{' / '.join(missing)}", "补门控结论。")
            failed = [name for name in required if gates.get(name) == "fail"]
            if failed:
                error(
                    "item-gates",
                    f"工作项 {label} 已 done 但门控未过：{' / '.join(failed)}",
                    "返工或改回 in_progress。",
                )
        sensitive = item.get("sensitive", [])
        if not isinstance(sensitive, list):
            error("item-sensitive", f"工作项 {label} 的 sensitive 必须是数组", "写成类别列表。")
            sensitive = []
        for value in sensitive:
            if value not in SENSITIVE_VALUES:
                error("item-sensitive", f"工作项 {label} 敏感类别未知：{value!r}", "只取敏感八类。")
        confirmation = item.get("confirmation")
        if confirmation is not None and confirmation not in CONFIRMATION_VALUES:
            error(
                "item-confirmation",
                f"工作项 {label} 的 confirmation 非法：{confirmation!r}",
                "只取 " + " / ".join(CONFIRMATION_VALUES) + "。",
            )
        if item_status == "done" and sensitive and confirmation != "confirmed":
            error("item-confirmation", f"敏感工作项 {label} 已 done 但未二次确认", "补 confirmation: confirmed。")
        rework = item.get("rework", 0)
        if not isinstance(rework, int) or rework < 0:
            error("item-rework", f"工作项 {label} 的 rework 必须是非负整数", "默认 0。")
        elif rework > 3:
            error("item-rework", f"工作项 {label} 返工 {rework} 轮，超过 3 轮上限", "停下问用户，不继续自动返工。")
        dependencies = item.get("dependencies", [])
        if not isinstance(dependencies, list):
            error("item-dependencies", f"工作项 {label} 的 dependencies 必须是数组", "写工作项编号列表。")
        elif any(str(dep) not in seen and str(dep) != sequence for dep in dependencies):
            warn("item-dependencies", f"工作项 {label} 的依赖暂不在卡内：{dependencies}", "补依赖或确认已删除。")
        if item.get("description") is not None and not isinstance(item.get("description"), str):
            error("item-description", f"工作项 {label} 的 description 必须是字符串", "写一行说明。")

    if status == "done":
        pending = [item for item in items if isinstance(item, dict) and item.get("status") in OPEN_STATES]
        if pending:
            names = "、".join(str(item.get("sequence") or "?") for item in pending[:8])
            error(
                "delivery-done-open-items",
                f"交付标 done 但还有未完成工作项：{names}",
                "先把工作项做完或标 blocked/skipped。",
            )
        skipped = [item for item in items if isinstance(item, dict) and item.get("status") == "skipped"]
        if skipped:
            names = "、".join(str(item.get("sequence") or "?") for item in skipped)
            warn("delivery-skipped", f"交付含跳过的工作项：{names}", "列出跳过的门控与原因，交用户确认。")
        has_code = any(isinstance(item, dict) and item.get("type") == "code" for item in items)
        if has_code:
            if not isinstance(proof, dict) or not proof.get("commit"):
                error("proof-missing", "代码交付标 done 但缺 proof.commit", "补整卡可复跑凭证。")
            elif not str(proof.get("command") or "").strip():
                error("proof-command", "代码交付标 done 但缺 proof.command", "写可复跑命令。")
    return issues


def render_tasks(data: dict[str, Any]) -> str:
    """把 delivery.json 渲染成 TASKS.md 人读视图。"""
    title = str(data.get("title") or data.get("directory") or "交付")
    status = str(data.get("status") or "?")
    items = data.get("items") if isinstance(data.get("items"), list) else []
    done = sum(1 for item in items if isinstance(item, dict) and item.get("status") == "done")
    open_count = sum(1 for item in items if isinstance(item, dict) and item.get("status") in OPEN_STATES)

    def cell(value: Any) -> str:
        return str(value if value is not None else "").replace("|", "\\|").replace("\n", " ").strip()

    lines = [
        f"# TASKS —— {title}",
        "",
        f"> 本文件由 `delivery_state.py render` 从 `delivery.json` 生成，勿手改。状态：{status}；",
        f"> 工作项 {len(items)} 个，完成 {done}，未完成 {open_count}。",
        "",
        "| 编号 | 名称 | 类型 | 状态 | 提交 | 文件范围 | 门控 | 敏感改动 | 二次确认 | 返工 | 依赖 | 说明 |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for item in items:
        if not isinstance(item, dict):
            continue
        gates = item.get("gates") if isinstance(item.get("gates"), dict) else {}
        gate_text = " ".join(f"{name}={value}" for name, value in gates.items())
        sensitive = item.get("sensitive") if isinstance(item.get("sensitive"), list) else []
        dependencies = item.get("dependencies") if isinstance(item.get("dependencies"), list) else []
        scope = item.get("scope") if isinstance(item.get("scope"), list) else []
        commit = str(item.get("commit") or "")
        lines.append(
            "| "
            + " | ".join(
                [
                    cell(item.get("sequence")),
                    cell(item.get("name")),
                    cell(item.get("type")),
                    cell(item.get("status")),
                    cell(commit[:7] if commit else "-"),
                    cell(", ".join(str(value) for value in scope) or "-"),
                    cell(gate_text or "-"),
                    cell(", ".join(str(value) for value in sensitive) or "-"),
                    cell(item.get("confirmation") or "-"),
                    cell(item.get("rework", 0)),
                    cell(", ".join(str(value) for value in dependencies) or "-"),
                    cell(item.get("description") or "-"),
                ]
            )
            + " |"
        )
    lines.extend(["", "门控值：`pass` / `fail` / `skip` / `not_applicable`。人读报告显示为大写。", ""])
    return "\n".join(lines)


def read_frontmatter(path: Path) -> dict[str, str]:
    """读取 handoff 的标量 frontmatter；读不到返回空字典。"""
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return {}
    lines = text.lstrip("\ufeff").splitlines()
    if not lines or lines[0].strip() != "---":
        return {}
    meta: dict[str, str] = {}
    for line in lines[1:]:
        if line.strip() == "---":
            break
        match = re.match(r"^([A-Za-z0-9_-]+):\s*(.*)$", line)
        if match:
            meta[match.group(1)] = match.group(2).strip().strip("'\"")
    return meta


def scan_handoffs(root: Path, directory: str) -> list[dict[str, str]]:
    """只读扫描用户级交接目录（及旧项目级 .claude/handoff）里指向这张卡的交接。"""
    candidates: list[Path] = []
    legacy = Path(root) / ".claude" / "handoff"
    if legacy.is_dir():
        candidates.extend(sorted(legacy.glob("handoff-*.md")))
    user_root = Path(os.environ.get("SESSION_HANDOFF_DIR") or Path.home() / ".nexusops" / "handoff")
    if user_root.is_dir():
        candidates.extend(sorted(user_root.glob("*/handoff-*.md")))
    found: list[dict[str, str]] = []
    seen: set[Path] = set()
    for path in candidates:
        if path in seen:
            continue
        seen.add(path)
        meta = read_frontmatter(path)
        if meta.get("delivery") == directory or directory in path.name:
            found.append(
                {
                    "file": path.name,
                    "status": meta.get("status", ""),
                    "from": meta.get("from", ""),
                    "delivery": meta.get("delivery", ""),
                }
            )
    return found
