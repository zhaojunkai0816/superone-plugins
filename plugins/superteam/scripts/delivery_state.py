#!/usr/bin/env python3
"""交付执行跟踪账本写入口（delivery_state）。

写 `.claude/delivery/<directory>/delivery.json`，生成 TASKS.md 人读视图、
输出交接片段、只读扫描 handoff。`delivery.json` 只跟踪执行状态；交付核心
文档是 INTENT / PLAN / DESIGN / DECISIONS / SUMMARY，不在本脚本维护。

用法：
  python3 delivery_state.py [--root DIR] set <directory> <sequence> [选项]
  python3 delivery_state.py [--root DIR] set-delivery <directory> [选项]
  python3 delivery_state.py [--root DIR] confirm <directory> <sequence> --result confirmed|changed
  python3 delivery_state.py [--root DIR] rework <directory> <sequence> [--set N]
  python3 delivery_state.py [--root DIR] show <directory> [--format table|json]
  python3 delivery_state.py [--root DIR] render <directory> [--check]
  python3 delivery_state.py [--root DIR] handoff <directory>

退出码：0 成功；1 校验失败或状态不一致；2 用法错误。
"""

from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import Any

from delivery_model import (
    CARD_NAME,
    CONFIRMATION_VALUES,
    DELIVERY_STATUS,
    ITEM_STATUS,
    ITEM_TYPES,
    SENSITIVE_VALUES,
    Issue,
    card_path,
    find_root,
    load_card,
    open_items,
    render_tasks,
    save_card,
    scan_handoffs,
    validate_card,
)


def print_issues(issues: Sequence[Issue]) -> None:
    """打印校验发现。"""
    errors = [item for item in issues if item.level == "ERROR"]
    warnings = [item for item in issues if item.level == "WARN"]
    verdict = "FAIL" if errors else ("WARN" if warnings else "PASS")
    print(f"[{verdict}] delivery.json 校验：{len(errors)} 项 ERROR，{len(warnings)} 项 WARN")
    for item in issues:
        print(f"  [{item.level}] {item.rule}  {item.message}")
        if item.hint:
            print(f"    修法：{item.hint}")


def write_card(card: Path, data: dict[str, Any], root: Path, render: bool = True) -> bool:
    """校验后写 delivery.json，并按需重生成 TASKS.md。"""
    issues = validate_card(data, card, root)
    print_issues(issues)
    if any(item.level == "ERROR" for item in issues):
        return False
    save_card(card / "delivery.json", data)
    if render:
        (card / "TASKS.md").write_text(render_tasks(data), encoding="utf-8")
    print(f"[PASS] 已写入 {card / 'delivery.json'}")
    return True


def new_card(directory: str) -> dict[str, Any]:
    """新卡初始结构。"""
    return {
        "schema": 1,
        "directory": directory,
        "task": "",
        "title": directory,
        "status": "in_progress",
        "reference": [],
        "proof": {},
        "items": [],
    }


def load_or_create(root: Path, directory: str) -> dict[str, Any]:
    """读取卡；不存在时创建初始结构，但拒绝在新老模式之间偷渡。"""
    if not CARD_NAME.match(directory):
        raise ValueError(f"交付目录名必须是 14 位时间戳开头：{directory}")
    card = card_path(root, directory)
    data = load_card(card / "delivery.json")
    if data is not None:
        return data
    if (card / "TASKS.md").is_file() or (card / "INTENT.md").is_file():
        if (card / "INTENT.md").is_file() and not (card / "TASKS.md").is_file():
            # 新卡允许只有叙事 INTENT；没有 delivery.json 视为尚未建账，允许继续。
            return new_card(directory)
        raise ValueError(f"检测到老模式交付卡（有 TASKS.md 且无 delivery.json）：{directory}；按老模式跑，不自动迁移。")
    return new_card(directory)


def find_item(data: dict[str, Any], sequence: str) -> dict[str, Any] | None:
    """按编号找工作项。"""
    items = data.get("items")
    if not isinstance(items, list):
        return None
    for item in items:
        if isinstance(item, dict) and item.get("sequence") == sequence:
            return item
    return None


def parse_gates(values: Sequence[str] | None) -> dict[str, str]:
    """解析 --gate name=value。"""
    gates: dict[str, str] = {}
    for value in values or []:
        name, sep, verdict = value.partition("=")
        if not sep or not name.strip() or not verdict.strip():
            raise ValueError(f"--gate 需要 name=value：{value}")
        gates[name.strip()] = verdict.strip()
    return gates


def cmd_set(args: argparse.Namespace, root: Path) -> int:
    """更新或创建工作项。"""
    data = load_or_create(root, args.directory)
    items = data.setdefault("items", [])
    item = find_item(data, args.sequence)
    if item is None:
        item = {
            "sequence": args.sequence,
            "name": args.sequence,
            "type": "code",
            "status": "todo",
            "gates": {},
            "sensitive": [],
            "rework": 0,
            "dependencies": [],
            "description": "",
        }
        items.append(item)
    if args.name is not None:
        item["name"] = args.name
    if args.item_type is not None:
        item["type"] = args.item_type
    if args.status is not None:
        item["status"] = args.status
    if args.commit is not None:
        item["commit"] = args.commit
    if args.scope is not None:
        item["scope"] = list(args.scope)
    if args.gate is not None:
        item.setdefault("gates", {}).update(parse_gates(args.gate))
    if args.sensitive is not None:
        item["sensitive"] = list(args.sensitive)
    if args.confirmation is not None:
        item["confirmation"] = args.confirmation
    if args.rework is not None:
        item["rework"] = args.rework
    if args.dependencies is not None:
        item["dependencies"] = list(args.dependencies)
    if args.description is not None:
        item["description"] = args.description
    card = card_path(root, args.directory)
    return 0 if write_card(card, data, root, render=not args.no_render) else 1


def cmd_set_delivery(args: argparse.Namespace, root: Path) -> int:
    """更新交付级字段。"""
    data = load_or_create(root, args.directory)
    if args.status is not None:
        data["status"] = args.status
    if args.task is not None:
        data["task"] = args.task
    if args.title is not None:
        data["title"] = args.title
    if args.reference is not None:
        data["reference"] = list(args.reference)
    proof = data.setdefault("proof", {})
    if args.proof_commit is not None:
        proof["commit"] = args.proof_commit
    if args.proof_command is not None:
        proof["command"] = args.proof_command
    if args.proof_result is not None:
        proof["result"] = args.proof_result
    card = card_path(root, args.directory)
    return 0 if write_card(card, data, root, render=True) else 1


def cmd_confirm(args: argparse.Namespace, root: Path) -> int:
    """记录敏感改动的二次确认结果。"""
    data = load_or_create(root, args.directory)
    item = find_item(data, args.sequence)
    if item is None:
        raise ValueError(f"找不到工作项：{args.sequence}")
    if not item.get("sensitive"):
        raise ValueError(f"工作项 {args.sequence} 没有 sensitive 类别，不需要二次确认。")
    item["confirmation"] = args.result
    if args.result == "changed":
        item["status"] = "in_progress"
        item["rework"] = int(item.get("rework") or 0) + 1
    card = card_path(root, args.directory)
    return 0 if write_card(card, data, root, render=True) else 1


def cmd_rework(args: argparse.Namespace, root: Path) -> int:
    """工作项返工轮次 +1 或直接设值。"""
    data = load_or_create(root, args.directory)
    item = find_item(data, args.sequence)
    if item is None:
        raise ValueError(f"找不到工作项：{args.sequence}")
    item["rework"] = args.set_value if args.set_value is not None else int(item.get("rework") or 0) + 1
    card = card_path(root, args.directory)
    return 0 if write_card(card, data, root, render=True) else 1


def cmd_show(args: argparse.Namespace, root: Path) -> int:
    """只读展示交付状态与相关交接。"""
    card = card_path(root, args.directory)
    data = load_card(card / "delivery.json")
    if data is None:
        print(f"[WARN] 没有 delivery.json：{card}；按老模式跑 delivery_audit.py 看 INTENT/TASKS。")
        return 0
    issues = validate_card(data, card, root)
    handoffs = scan_handoffs(root, args.directory)
    if args.format == "json":
        payload = {"card": data, "issues": [item.as_dict() for item in issues], "handoffs": handoffs}
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        return 1 if any(item.level == "ERROR" for item in issues) else 0
    done = sum(1 for item in data.get("items", []) if isinstance(item, dict) and item.get("status") == "done")
    total = len(data.get("items", [])) if isinstance(data.get("items"), list) else 0
    print(f"[PASS] 交付卡 {args.directory}：{data.get('title') or '-'}")
    print(f"状态：{data.get('status')}；工作项 {done}/{total} 完成")
    print()
    print(render_tasks(data))
    if handoffs:
        print("相关交接：")
        for handoff in handoffs:
            print(f"  {handoff['file']}  status={handoff['status'] or '?'}  from={handoff['from'] or '?'}")
    else:
        print("相关交接：无")
    if issues:
        print()
        print_issues(issues)
    return 1 if any(item.level == "ERROR" for item in issues) else 0


def cmd_render(args: argparse.Namespace, root: Path) -> int:
    """生成或校验 TASKS.md 人读视图。"""
    card = card_path(root, args.directory)
    data = load_card(card / "delivery.json")
    if data is None:
        raise ValueError(f"找不到 delivery.json：{card}")
    text = render_tasks(data)
    target = card / "TASKS.md"
    if args.check:
        current = target.read_text(encoding="utf-8") if target.is_file() else ""
        if current == text:
            print(f"[PASS] TASKS.md 与 delivery.json 同步：{target}")
            return 0
        print(f"[FAIL] TASKS.md 与 delivery.json 不一致：{target}")
        print("修法：跑 delivery_state.py render <directory> 重新生成。")
        return 1
    target.write_text(text, encoding="utf-8")
    print(f"[PASS] 已生成 {target}")
    return 0


def cmd_handoff(args: argparse.Namespace, root: Path) -> int:
    """输出交接片段：delivery 字段 + 可粘贴的下一步。"""
    card = card_path(root, args.directory)
    data = load_card(card / "delivery.json")
    if data is None:
        raise ValueError(f"找不到 delivery.json：{card}")
    pending = open_items(data)
    print(f"delivery: {args.directory}")
    print()
    print(f"Next move: 先跑 /superteam:status {args.directory} 读 delivery.json；从第一个未完成工作项继续。")
    if pending:
        names = "、".join(f"{item.get('sequence')} {item.get('name')}（{item.get('status')}）" for item in pending[:8])
        print(f"当前未完成：{names}")
    else:
        print("当前无未完成工作项；如交付已完成，写 SUMMARY 并把交付状态置 done。")
    return 0


def build_parser() -> argparse.ArgumentParser:
    """构造命令行解析器。"""
    parser = argparse.ArgumentParser(description="交付状态账本写入口")
    parser.add_argument("--root", default="", help="项目根；默认从当前目录向上找")
    sub = parser.add_subparsers(dest="command", required=True)

    set_parser = sub.add_parser("set", help="更新或创建工作项")
    set_parser.add_argument("directory")
    set_parser.add_argument("sequence")
    set_parser.add_argument("--name")
    set_parser.add_argument("--type", dest="item_type", choices=ITEM_TYPES)
    set_parser.add_argument("--status", choices=ITEM_STATUS)
    set_parser.add_argument("--commit")
    set_parser.add_argument("--scope", action="append")
    set_parser.add_argument("--gate", action="append", metavar="NAME=VALUE")
    set_parser.add_argument("--sensitive", action="append", choices=SENSITIVE_VALUES)
    set_parser.add_argument("--confirmation", choices=CONFIRMATION_VALUES)
    set_parser.add_argument("--rework", type=int)
    set_parser.add_argument("--dependencies", action="append")
    set_parser.add_argument("--description")
    set_parser.add_argument("--no-render", action="store_true")
    set_parser.set_defaults(func=cmd_set)

    delivery_parser = sub.add_parser("set-delivery", help="更新交付级字段")
    delivery_parser.add_argument("directory")
    delivery_parser.add_argument("--status", choices=DELIVERY_STATUS)
    delivery_parser.add_argument("--task")
    delivery_parser.add_argument("--title")
    delivery_parser.add_argument("--reference", action="append")
    delivery_parser.add_argument("--proof-commit")
    delivery_parser.add_argument("--proof-command")
    delivery_parser.add_argument("--proof-result")
    delivery_parser.set_defaults(func=cmd_set_delivery)

    confirm_parser = sub.add_parser("confirm", help="记录二次确认")
    confirm_parser.add_argument("directory")
    confirm_parser.add_argument("sequence")
    confirm_parser.add_argument("--result", required=True, choices=("confirmed", "changed"))
    confirm_parser.set_defaults(func=cmd_confirm)

    rework_parser = sub.add_parser("rework", help="返工轮次 +1 或设值")
    rework_parser.add_argument("directory")
    rework_parser.add_argument("sequence")
    rework_parser.add_argument("--set", dest="set_value", type=int)
    rework_parser.set_defaults(func=cmd_rework)

    show_parser = sub.add_parser("show", help="只读展示交付状态")
    show_parser.add_argument("directory")
    show_parser.add_argument("--format", choices=("table", "json"), default="table")
    show_parser.set_defaults(func=cmd_show)

    render_parser = sub.add_parser("render", help="生成或校验 TASKS.md")
    render_parser.add_argument("directory")
    render_parser.add_argument("--check", action="store_true")
    render_parser.set_defaults(func=cmd_render)

    handoff_parser = sub.add_parser("handoff", help="输出交接片段")
    handoff_parser.add_argument("directory")
    handoff_parser.set_defaults(func=cmd_handoff)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    """命令行入口。"""
    parser = build_parser()
    args = parser.parse_args(argv)
    root = Path(args.root).resolve() if args.root else find_root(Path.cwd())
    try:
        return args.func(args, root)
    except ValueError as error:
        print(f"[FAIL] {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
