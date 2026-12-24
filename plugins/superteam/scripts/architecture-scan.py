#!/usr/bin/env python3
"""AI 协作资产盘点：资产清单、加载层归属、description 长度、reference 孤儿候选。

用法：python3 architecture-scan.py [--root <项目根>] [--format json|text]
退出码：0 扫描完成且无 ERROR；1 有 ERROR；2 用法错误。
"""

import argparse
import glob
import json
import os
import re
import sys

FM_RE = re.compile(r"^---\s*$")
NAME_RE = re.compile(r"^name:\s*(.+)$")
DESC_RE = re.compile(r"^description:\s*(.*)$")


def read_frontmatter(path):
    """读 frontmatter，返回 (name, description, body_lines)。"""
    name = ""
    desc_parts = []
    in_fm = False
    in_desc_block = False
    body = []
    with open(path, encoding="utf-8", errors="ignore") as handle:
        for raw in handle:
            line = raw.rstrip("\n")
            if FM_RE.match(line):
                in_fm = not in_fm
                continue
            if in_fm:
                m = NAME_RE.match(line)
                if m:
                    name = m.group(1).strip().strip("'\"")
                    continue
                m = DESC_RE.match(line)
                if m:
                    value = m.group(1).strip()
                    if value in ("|", ">", "|-", ">-"):
                        in_desc_block = True
                    else:
                        desc_parts.append(value.strip("'\""))
                    continue
                if in_desc_block:
                    if line.startswith((" ", "\t")):
                        desc_parts.append(line.strip())
                    elif line.strip():
                        in_desc_block = False
            else:
                body.append(line)
    return name, " ".join(p for p in desc_parts if p), [b for b in body if b.strip()]


def rel(root, path):
    """返回相对项目根的 POSIX 路径。"""
    return os.path.relpath(path, root).replace(os.sep, "/")


def add(assets, findings, root, path, kind, layer):
    """登记一个资产并做 description、命名与体量检查。"""
    name, desc, body = read_frontmatter(path)
    assets.append(
        {
            "path": rel(root, path),
            "type": kind,
            "layer": layer,
            "name": name,
            "description_length": len(desc),
            "lines": len(body),
        }
    )
    if kind in ("skill", "command", "agent"):
        if not desc:
            findings.append({"severity": "ERROR", "path": rel(root, path), "check": "description 缺失"})
        elif len(desc) > 1024:
            findings.append(
                {"severity": "ERROR", "path": rel(root, path), "check": f"description {len(desc)} 字符超过 1024"}
            )
        elif len(desc) > 300:
            findings.append({"severity": "WARN", "path": rel(root, path), "check": f"description {len(desc)} 字符偏长"})
    if kind == "skill":
        if name and os.path.basename(os.path.dirname(path)) != name:
            findings.append({"severity": "ERROR", "path": rel(root, path), "check": "skill name 与目录名不一致"})
        if len(body) > 500:
            findings.append(
                {"severity": "WARN", "path": rel(root, path), "check": f"SKILL.md 正文 {len(body)} 行超过 500"}
            )


def scan_skill_refs(root, skill_md, findings):
    """检查 skill 的 references 是否在正文中链达。"""
    skill_dir = os.path.dirname(skill_md)
    with open(skill_md, encoding="utf-8", errors="ignore") as f:
        text = f.read()
    refs = sorted(glob.glob(os.path.join(skill_dir, "references", "**", "*.md"), recursive=True))
    for ref in refs:
        rel_ref = os.path.relpath(ref, skill_dir).replace(os.sep, "/")
        base = os.path.basename(ref)
        if rel_ref not in text and base not in text:
            findings.append(
                {
                    "severity": "WARN",
                    "path": rel(root, ref),
                    "check": "reference 无加载触发候选",
                }
            )


def scan(root):
    """扫描项目根，返回资产清单与 findings。"""
    root = os.path.abspath(root)
    assets = []
    findings = []

    for name in ("AGENTS.md", "CLAUDE.md"):
        path = os.path.join(root, name)
        if os.path.isfile(path):
            add(assets, findings, root, path, "rule", "常驻层")

    for path in sorted(glob.glob(os.path.join(root, ".claude", "rules", "*.md"))):
        add(assets, findings, root, path, "rule", "常驻层")

    for path in sorted(glob.glob(os.path.join(root, ".claude", "skills", "*", "SKILL.md"))):
        add(assets, findings, root, path, "skill", "激活层")
        scan_skill_refs(root, path, findings)

    for path in sorted(glob.glob(os.path.join(root, ".claude", "commands", "*.md"))):
        add(assets, findings, root, path, "command", "入口层")

    for path in sorted(glob.glob(os.path.join(root, ".claude", "agents", "*.md"))):
        add(assets, findings, root, path, "agent", "派发层")

    for path in sorted(glob.glob(os.path.join(root, "plugins", "*", "skills", "*", "SKILL.md"))):
        add(assets, findings, root, path, "skill", "激活层")
        scan_skill_refs(root, path, findings)

    for path in sorted(glob.glob(os.path.join(root, "plugins", "*", "commands", "*.md"))):
        add(assets, findings, root, path, "command", "入口层")

    for path in sorted(glob.glob(os.path.join(root, "plugins", "*", "agents", "*.md"))):
        add(assets, findings, root, path, "agent", "派发层")

    for path in sorted(glob.glob(os.path.join(root, "plugins", "*", "hooks", "hooks.json"))):
        assets.append(
            {
                "path": rel(root, path),
                "type": "hook",
                "layer": "事件层",
                "name": "",
                "description_length": 0,
                "lines": 0,
            }
        )

    for path in sorted(glob.glob(os.path.join(root, "docs", "**", "*.md"), recursive=True)):
        assets.append(
            {
                "path": rel(root, path),
                "type": "doc",
                "layer": "按需层",
                "name": "",
                "description_length": 0,
                "lines": 0,
            }
        )

    desc_groups = {}
    for asset in assets:
        if asset["type"] == "skill" and asset["description_length"]:
            key = asset["path"].split("/")[-2] + "|" + str(asset["description_length"])
            desc_groups.setdefault(key, []).append(asset["path"])
    for paths in desc_groups.values():
        if len(paths) > 1:
            findings.append(
                {"severity": "WARN", "path": paths[0], "check": "多个 skill description 长度相同，核对是否重复"}
            )

    errors = sum(1 for f in findings if f["severity"] == "ERROR")
    warnings = sum(1 for f in findings if f["severity"] == "WARN")
    return {
        "root": root,
        "assets": assets,
        "findings": findings,
        "summary": {"assets": len(assets), "errors": errors, "warnings": warnings},
    }


def print_text(result):
    """以文本格式打印扫描结果。"""
    summary = result["summary"]
    print(f"[PASS] 资产 {summary['assets']} 件 · ERROR {summary['errors']} · WARN {summary['warnings']}")
    for f in result["findings"]:
        print(f"[{f['severity']}] {f['path']} · {f['check']}")
    for a in result["assets"]:
        print(f"  {a['layer']} · {a['type']} · {a['path']} · {a['lines']} 行 · desc {a['description_length']}")


def main(argv=None):
    """命令行入口，返回退出码。"""
    parser = argparse.ArgumentParser(description="AI 协作资产盘点")
    parser.add_argument("--root", default=".", help="项目根，缺省当前目录")
    parser.add_argument("--format", choices=["json", "text"], default="text")
    args = parser.parse_args(argv)
    if not os.path.isdir(args.root):
        print(f"项目根不存在：{args.root}", file=sys.stderr)
        return 2
    result = scan(args.root)
    if args.format == "json":
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print_text(result)
    return 1 if result["summary"]["errors"] else 0


if __name__ == "__main__":
    sys.exit(main())
