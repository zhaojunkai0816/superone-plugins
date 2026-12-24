"""扫描 PIT XML 报告，按 survivor / error、模块分数下限与等价变异豁免判定。

默认扫描 ``server/**/target/pit-reports/mutations.xml``；其他布局用 ``--root`` 或调整 glob。

用法：
  python3 scripts/mutation_gate.py --root <repo-root> [--floor <0-100>] [--exemptions <file>]
退出码：
  0 通过；1 有未豁免 survivor / error 或低于 floor；2 缺少报告或输入错误。
"""

from __future__ import annotations

import argparse
import xml.etree.ElementTree as ET
from pathlib import Path

FAIL_STATUSES = {"SURVIVED", "RUN_ERROR", "TIMED_OUT", "MEMORY_ERROR", "NON_VIABLE"}


def load_exemptions(path: Path | None) -> list[dict[str, str]]:
    """读取等价变异豁免台账；空文件或缺文件返回空列表。

    行格式：``<class>#<method>|<line>|<mutator 描述或 *>|<reason>|...``；
    以 ``#`` 开头或空行忽略。
    """
    if path is None or not path.is_file():
        return []
    entries: list[dict[str, str]] = []
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        parts = [part.strip() for part in line.split("|")]
        if len(parts) < 4:
            continue
        entries.append(
            {
                "target": parts[0],
                "line": parts[1],
                "mutator": parts[2],
                "reason": "|".join(parts[3:]),
            }
        )
    return entries


def exemption_reason(mutation: ET.Element, entries: list[dict[str, str]]) -> str | None:
    """返回命中的豁免理由；未命中返回 None。"""
    class_name = mutation.findtext("mutatedClass") or ""
    method = mutation.findtext("mutatedMethod") or ""
    line = mutation.findtext("lineNumber") or ""
    description = mutation.findtext("description") or ""
    target = f"{class_name}#{method}"
    for entry in entries:
        if entry["target"] != target or entry["line"] != line:
            continue
        mutator = entry["mutator"]
        if mutator and mutator != "*" and mutator not in description:
            continue
        return entry["reason"]
    return None


def main() -> None:
    """汇总 PIT 报告并按门禁规则退出。"""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path.cwd())
    parser.add_argument("--floor", type=float, default=0.0)
    parser.add_argument("--exemptions", type=Path)
    args = parser.parse_args()

    reports = sorted(args.root.glob("server/**/target/pit-reports/mutations.xml"))
    if not reports:
        print("mutation gate 红：找不到 server/**/target/pit-reports/mutations.xml，先跑 source 变异")
        raise SystemExit(2)

    exemptions = load_exemptions(args.exemptions)
    counts: dict[str, int] = {}
    failures: list[tuple[Path, ET.Element]] = []
    exempted: list[tuple[str, str]] = []
    for report in reports:
        tree = ET.parse(report)
        for mutation in tree.getroot().findall("mutation"):
            status = mutation.get("status", "UNKNOWN")
            counts[status] = counts.get(status, 0) + 1
            if status not in FAIL_STATUSES:
                continue
            reason = exemption_reason(mutation, exemptions) if status == "SURVIVED" else None
            if reason:
                class_name = mutation.findtext("mutatedClass") or "?"
                method = mutation.findtext("mutatedMethod") or "?"
                line = mutation.findtext("lineNumber") or "?"
                exempted.append((f"{class_name}#{method} line {line}", reason))
            else:
                failures.append((report, mutation))

    killed = counts.get("KILLED", 0)
    survived = counts.get("SURVIVED", 0)
    effective_survived = survived - len(exempted)
    denominator = killed + effective_survived
    score = (killed / denominator * 100.0) if denominator else 100.0
    errors = sum(counts.get(status, 0) for status in FAIL_STATUSES if status != "SURVIVED")

    print(
        f"PIT：killed={killed} survived={survived} exempted={len(exempted)} "
        f"unexempted={effective_survived} no_coverage={counts.get('NO_COVERAGE', 0)} "
        f"score={score:.1f}% reports={len(reports)}"
    )
    for status, count in sorted(counts.items()):
        print(f"  {status}: {count}")
    for target, reason in exempted:
        print(f"  豁免 {target}：{reason}")
    if failures:
        print("未通过的变异体（前 10）：")
        for report, mutation in failures[:10]:
            class_name = mutation.findtext("mutatedClass") or "?"
            method = mutation.findtext("mutatedMethod") or "?"
            line = mutation.findtext("lineNumber") or "?"
            print(f"  {mutation.get('status')} {class_name}#{method} line {line} ({report})")

    if effective_survived or errors or (args.floor > 0 and score < args.floor):
        raise SystemExit(1)
    raise SystemExit(0)


if __name__ == "__main__":
    main()
