#!/usr/bin/env python3
"""校验 TEST-DESIGN.md 的 AC 层矩阵：主断言层唯一、文案引用编号、状态合法。

用法：
  python3 check_test_design.py <TEST-DESIGN.md>

退出码：
  0 通过；1 有 ERROR；2 用法错误。

只检查文档结构事实，不判断断言内容是否充分。
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

PRIMARY_LAYERS = {"unit", "api", "ui", "e2e", "非用户可见"}
STATUSES = {"planned", "covered", "gap", "manual", "n-a", "redundant"}
TEXT_ID = re.compile(r"^MSG-[A-Z0-9-]+$")
AC_ID = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*-ac\d+$")


def split_row(line: str) -> list[str]:
    """拆分 markdown 表格行，返回去空白后的单元格。"""
    return [cell.strip() for cell in line.strip().strip("|").split("|")]


def find_section(lines: list[str], keywords: tuple[str, ...]) -> list[str] | None:
    """返回标题包含任一关键词的二级章节正文。"""
    start = None
    for index, line in enumerate(lines):
        if line.startswith("## ") and any(keyword in line for keyword in keywords):
            start = index + 1
            break
    if start is None:
        return None
    end = len(lines)
    for index in range(start, len(lines)):
        if lines[index].startswith("## "):
            end = index
            break
    return lines[start:end]


def parse_tables(section: list[str]) -> list[tuple[list[str], list[list[str]]]]:
    """取章节内所有 AC 矩阵表（同章节可能按 story 拆多张表）。"""
    blocks: list[list[str]] = []
    current: list[str] = []
    for line in section:
        if line.strip().startswith("|"):
            current.append(line)
        elif current:
            blocks.append(current)
            current = []
    if current:
        blocks.append(current)
    tables: list[tuple[list[str], list[list[str]]]] = []
    for block in blocks:
        if len(block) < 2:
            continue
        header = split_row(block[0])
        if "AC ID" not in header or "主断言层" not in header:
            continue
        data = [split_row(line) for line in block[2:]]
        tables.append((header, data))
    return tables


def validate(path: Path) -> list[str]:
    """返回 ERROR 列表；空列表表示通过。"""
    errors: list[str] = []
    lines = path.read_text(encoding="utf-8").splitlines()
    section = find_section(lines, ("AC 层覆盖矩阵", "AC 层矩阵"))
    if section is None:
        return ["缺少「AC 层覆盖矩阵」章节"]
    tables = parse_tables(section)
    if not tables:
        return ["「AC 层覆盖矩阵」缺少 AC 矩阵表"]
    errors: list[str] = []
    seen: dict[str, str] = {}
    for table_number, (header, rows) in enumerate(tables, start=1):
        required = ["AC ID", "主断言层", "断言命题", "其他层证据", "文案来源", "状态"]
        missing = [name for name in required if name not in header]
        if missing:
            errors.append(f"第 {table_number} 张 AC 矩阵缺列：{', '.join(missing)}")
            continue
        index = {name: header.index(name) for name in required}
        for row_number, row in enumerate(rows, start=1):
            if len(row) < len(header):
                errors.append(f"第 {table_number} 张表第 {row_number} 行列数不足：{row}")
                continue
            ac_id = row[index["AC ID"]]
            layer = row[index["主断言层"]]
            proposition = row[index["断言命题"]]
            evidence = row[index["其他层证据"]]
            text_id = row[index["文案来源"]]
            status = row[index["状态"]]
            if not AC_ID.match(ac_id):
                errors.append(f"{ac_id or row_number}：AC ID 格式不合法")
            if layer not in PRIMARY_LAYERS:
                errors.append(f"{ac_id}：主断言层必须是单个 {sorted(PRIMARY_LAYERS)}，实际为「{layer}」")
            if not proposition:
                errors.append(f"{ac_id}：断言命题为空")
            if not evidence:
                errors.append(f"{ac_id}：其他层证据为空，写「无」")
            if text_id not in {"无", "-"} and not TEXT_ID.match(text_id):
                errors.append(f"{ac_id}：文案来源必须写「无」或 MSG- 编号，实际为「{text_id}」")
            if status not in STATUSES:
                errors.append(f"{ac_id}：状态「{status}」不在 {sorted(STATUSES)}")
            previous = seen.get(ac_id)
            if previous and previous != layer:
                errors.append(f"{ac_id}：重复行主断言层冲突（{previous} / {layer}）")
            seen[ac_id] = layer
    return errors


def main(argv: list[str]) -> int:
    """入口：校验单个文件并输出结论。"""
    if len(argv) != 2:
        print("用法：python3 check_test_design.py <TEST-DESIGN.md>", file=sys.stderr)
        return 2
    path = Path(argv[1])
    if not path.is_file():
        print(f"[FAIL] 文件不存在：{path}", file=sys.stderr)
        return 2
    errors = validate(path)
    if errors:
        print(f"[FAIL] {path}：{len(errors)} 个 ERROR")
        for error in errors:
            print(f"  [ERROR] {error}")
        return 1
    print(f"[PASS] {path}：AC 矩阵结构合规")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
