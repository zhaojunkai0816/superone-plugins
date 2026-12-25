#!/usr/bin/env python3
"""Harness 确定性扫描：把 init / update 对账里机械可判的部分收敛成一份清单。

正文只写「怎么判读、要不要确认」，逐条检查由本脚本执行，避免 reference 里堆长清单。
project.yaml 的读取经 nexusops-plugins CLI（脚本不自行解析 YAML）；CLI 缺失时该项标 unknown，不猜。

用法：
  python3 scan.py [--root <项目根>] [--section <小节>|all] [--format json|text]
小节：config / memory / rules / scripts / docs / hooks / version / links / xref
退出码：0 扫描完成（不代表全绿）/ 2 用法或根目录不可用。

检查项（--section）：
  config   必落键与版本开关（经 nexusops-plugins config）
  memory   .gitignore 两行、根索引与正文的孤儿 / 悬空
  rules    .claude/rules 遗留插件侧文件
  scripts  scripts/ 清单与引用面（AGENTS / rules / hooks / CI / package.json）
  docs     docs/README 存在、顶层结构漂移、.gitkeep 残留
  hooks    core.hooksPath 与 pre-commit / commit-msg 转发
  version  版本开关、遗留 rules/versioning.md 与 version-gate.sh
  links    AGENTS.md、docs/、.claude/ 下 Markdown 的相对链接可达性
  xref     AGENTS / rules / command / agent / skill 之间的双向引用、reference 回指自身 SKILL、reference 单源声明
"""

import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

CONFIG_KEYS = (
    "nexusops.project.name",
    "nexusops.rules.provenance.enabled",
    "nexusops.rules.push.protected_branches",
    "nexusops.knowledge.enabled",
    "nexusops.version.enabled",
)
DOC_TOP_ALLOWED = {
    "README.md",
    "decisions",
    "domain",
    "services",
    "flows",
    "sop",
    "troubleshooting",
    "architecture",
    "ui",
    "topics",
    "requirements",
    "spec",
    "backlog",
    "data-model",
    "debt",
    "review",
    "references",
}
LINK_RE = re.compile(r"\]\(([^)#\s]+)(#[^)]*)?\)")
MD_LINK_RE = re.compile(r"\]\(([^)\s]+\.md)(?:#[^)]*)?\)")
MD_TICK_RE = re.compile(r"`([^`\s]+\.md)(?:#[^`]*)?`")
OWNER_DECL_RE = re.compile(r"(单源是|唯一真相源|正典在|本文件不复制|不在此复制|投影：)")


def finding(section, check, status, path="", detail=""):
    """构造一条发现。status 取 pass / warn / missing / unknown。"""
    return {"section": section, "check": check, "status": status, "path": path, "detail": detail}


def cli_present():
    """Nexusops-plugins 是否在 PATH。"""
    return shutil.which("nexusops-plugins") is not None


def cli_config(root, key):
    """经 nexusops-plugins config 取键值；CLI 缺失或失败返回 None。"""
    if not cli_present():
        return None
    try:
        out = subprocess.run(
            ["nexusops-plugins", "config", key],
            cwd=root,
            capture_output=True,
            text=True,
            timeout=20,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    if out.returncode != 0:
        return None
    return out.stdout.strip()


def scan_config(root):
    """必落键与版本开关。"""
    rows = []
    present = cli_present()
    for key in CONFIG_KEYS:
        value = cli_config(root, key)
        if value is None or value == "":
            status = "missing" if present else "unknown"
            rows.append(finding("config", key, status, detail="键缺失" if present else "CLI 不可用"))
        elif value in ("{}", "null"):
            rows.append(finding("config", key, "missing", detail=value))
        else:
            rows.append(finding("config", key, "pass", detail=value))
    return rows


def scan_memory(root):
    """Memory 载体：gitignore、索引与正文一致性。"""
    rows = []
    gitignore = Path(root, ".gitignore")
    body = gitignore.read_text(encoding="utf-8", errors="replace") if gitignore.exists() else ""
    lines = {line.strip() for line in body.splitlines()}
    for target in (".claude/memory/", "MEMORY.md"):
        status = "pass" if target in lines else "missing"
        rows.append(finding("memory", f".gitignore 含 {target}", status, path=".gitignore"))
    index = Path(root, "MEMORY.md")
    memdir = Path(root, ".claude/memory")
    index_text = index.read_text(encoding="utf-8", errors="replace") if index.exists() else None
    bodies = sorted(p.stem for p in memdir.glob("*.md")) if memdir.is_dir() else []
    rows.append(
        finding("memory", "根 MEMORY.md 存在", "pass" if index_text is not None else "missing", path="MEMORY.md")
    )
    if index_text is not None:
        linked = set(re.findall(r"\]\(\.claude/memory/([^)]+)\.md\)|\(memory/([^)]+)\.md\)", index_text))
        linked = {a or b for a, b in linked}
        for name in bodies:
            if name not in linked:
                rows.append(finding("memory", "正文未被索引引用", "warn", path=f".claude/memory/{name}.md"))
        for name in linked - set(bodies):
            rows.append(finding("memory", "索引指向不存在的正文", "warn", path=f"MEMORY.md → {name}"))
    return rows


def scan_rules(root):
    """Rules 遗留文件。"""
    rows = []
    ruledir = Path(root, ".claude/rules")
    if not ruledir.is_dir():
        return [finding("rules", ".claude/rules 存在", "missing")]
    stale = ruledir / "context-layering.md"
    if stale.exists():
        rows.append(finding("rules", "遗留插件侧方法论", "warn", path=".claude/rules/context-layering.md"))
    return rows


def scan_scripts(root):
    """Scripts 清单与引用面。"""
    rows = []
    scriptdir = Path(root, "scripts")
    if not scriptdir.is_dir():
        return [finding("scripts", "scripts/ 存在", "missing")]
    files = sorted(p.name for p in scriptdir.iterdir() if p.suffix in (".sh", ".py", ".mjs"))
    rows.append(finding("scripts", "脚本清单", "pass", detail=", ".join(files)))
    haystack_paths = [
        Path(root, "AGENTS.md"),
        Path(root, ".claude/rules/verification-gates.md"),
        Path(root, "package.json"),
        Path(root, "Makefile"),
        Path(root, ".gitlab-ci.yml"),
    ]
    haystack = ""
    for path in haystack_paths:
        if path.exists():
            haystack += path.read_text(encoding="utf-8", errors="replace")
    for md in Path(root, "docs").rglob("*.md") if Path(root, "docs").is_dir() else []:
        haystack += md.read_text(encoding="utf-8", errors="replace")
    for hook in ("pre-commit", "commit-msg", "post-commit", "pre-push"):
        path = Path(root, ".githooks", hook)
        if path.exists():
            haystack += path.read_text(encoding="utf-8", errors="replace")
    for name in files:
        if name not in haystack:
            rows.append(finding("scripts", "零引用脚本", "warn", path=f"scripts/{name}"))
    return rows


def scan_docs(root):
    """Docs 结构与占位残留。"""
    rows = []
    docs = Path(root, "docs")
    if not docs.is_dir():
        return [finding("docs", "docs/ 存在", "missing")]
    readme = docs / "README.md"
    rows.append(finding("docs", "docs/README.md 存在", "pass" if readme.exists() else "missing", path="docs/README.md"))
    for child in sorted(docs.iterdir()):
        if child.is_dir() and child.name not in DOC_TOP_ALLOWED:
            rows.append(finding("docs", "顶层目录不在规范集", "warn", path=str(child.relative_to(root))))
    for placeholder in docs.rglob(".gitkeep"):
        if any(
            p.is_file() for p in placeholder.parent.iterdir() if p.name != ".gitkeep" and not p.name.startswith(".")
        ):
            rows.append(finding("docs", "残留 .gitkeep", "warn", path=str(placeholder.relative_to(root))))
    return rows


def scan_hooks(root):
    """Git hook 接线与转发内容。"""
    rows = []
    try:
        out = subprocess.run(["git", "config", "core.hooksPath"], cwd=root, capture_output=True, text=True, timeout=10)
        hooks_path = out.stdout.strip() if out.returncode == 0 else ""
    except (OSError, subprocess.TimeoutExpired):
        hooks_path = ""
    rows.append(
        finding("hooks", "core.hooksPath", "pass" if hooks_path else "missing", detail=hooks_path or ".git/hooks")
    )
    basedir = Path(root, hooks_path) if hooks_path else Path(root, ".git/hooks")
    for name in ("pre-commit", "commit-msg", "post-commit", "pre-push"):
        path = basedir / name
        rows.append(finding("hooks", name, "pass" if path.exists() else "missing", path=str(path)))
    return rows


def scan_version(root):
    """版本模块开关与遗留载体。"""
    rows = []
    value = cli_config(root, "nexusops.version.enabled")
    if value is None:
        rows.append(
            finding(
                "version",
                "nexusops.version.enabled",
                "unknown" if not cli_present() else "pass",
                detail="未启用（键缺失）" if cli_present() else "CLI 不可用",
            )
        )
    else:
        rows.append(finding("version", "nexusops.version.enabled", "pass", detail=value))
    legacy_rule = Path(root, ".claude/rules/versioning.md")
    if legacy_rule.exists():
        rows.append(finding("version", "遗留 rules/versioning.md", "warn", path=".claude/rules/versioning.md"))
    gate = Path(root, "scripts/version-gate.sh")
    if value == "true" and not gate.exists():
        rows.append(finding("version", "已启用但缺 version-gate.sh", "missing", path="scripts/version-gate.sh"))
    return rows


def scan_links(root):
    """Markdown 相对链接可达性（AGENTS.md、docs/、.claude/）。"""
    rows = []
    targets = [Path(root, "AGENTS.md")]
    for base in ("docs", ".claude"):
        basedir = Path(root, base)
        if basedir.is_dir():
            targets.extend(sorted(basedir.rglob("*.md")))
    for path in targets:
        if not path.is_file():
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        for match in LINK_RE.finditer(text):
            target = match.group(1)
            if re.match(r"^[a-z]+://", target) or target.startswith("${") or target.startswith("<"):
                continue
            resolved = (path.parent / target).resolve()
            if not resolved.exists():
                rows.append(finding("links", "死链", "warn", path=str(path.relative_to(root)), detail=target))
    if not rows:
        rows.append(finding("links", "相对链接", "pass"))
    return rows


def _resolve_md(src, token, by_name):
    """把 Markdown 引用解析成目标文件；相对路径优先，唯一同名文件兜底。"""
    if token.startswith(("http://", "https://", "mailto:", "#")):
        return None
    candidate = (src.parent / token).resolve()
    if candidate.is_file():
        return candidate
    same = by_name.get(Path(token).name, [])
    return same[0] if len(same) == 1 else None


def scan_xref(root):
    """引用结构：双向引用、reference 回指自身 SKILL、reference 写单源声明。"""
    root = Path(root)
    files = [root / "AGENTS.md", root / "CLAUDE.md"]
    for pattern in (".claude/rules/**/*.md", ".claude/commands/*.md", ".claude/agents/*.md", ".claude/skills/**/*.md"):
        files.extend(sorted(root.glob(pattern)))
    files = [path for path in dict.fromkeys(files) if path.is_file()]
    if not files:
        return [finding("xref", "引用结构", "missing", detail="未找到 AGENTS、rules、command、agent 或 skill 文件")]
    by_name = {}
    for path in files:
        by_name.setdefault(path.name, []).append(path)
    texts = {path: path.read_text(encoding="utf-8", errors="replace") for path in files}
    edges = {}
    first_line = {}
    for path, text in texts.items():
        refs = set()
        for lineno, line in enumerate(text.splitlines(), 1):
            if line.lstrip().startswith(("```", "~~~")):
                continue
            for rx in (MD_LINK_RE, MD_TICK_RE):
                for match in rx.finditer(line):
                    target = _resolve_md(path, match.group(1), by_name)
                    if target and target != path and target in texts:
                        refs.add(target)
                        first_line.setdefault((path, target), lineno)
        edges[path] = refs
    rows = []
    seen = set()
    for src, targets in edges.items():
        for dst in targets:
            pair = (min(src, dst), max(src, dst))
            if pair in seen or src not in edges.get(dst, set()):
                continue
            seen.add(pair)
            detail = (
                f"与 {dst.relative_to(root)} 互指"
                f"（{first_line.get((src, dst), '?')}/{first_line.get((dst, src), '?')} 行）"
            )
            rows.append(finding("xref", "双向引用", "warn", path=str(src.relative_to(root)), detail=detail))
    for path, text in texts.items():
        parts = path.parts
        if "references" not in parts:
            continue
        index = len(parts) - 1 - parts[::-1].index("references")
        skill_md = Path(*parts[:index], "SKILL.md").resolve()
        for lineno, line in enumerate(text.splitlines(), 1):
            if skill_md.is_file():
                for match in MD_LINK_RE.finditer(line):
                    if (path.parent / match.group(1)).resolve() == skill_md:
                        detail = f"{lineno} 行"
                        rows.append(
                            finding(
                                "xref",
                                "reference 回指自身 SKILL",
                                "warn",
                                path=str(path.relative_to(root)),
                                detail=detail,
                            )
                        )
            if OWNER_DECL_RE.search(line) and (".md" in line or "skill" in line or "command" in line):
                detail = f"{lineno} 行"
                rows.append(
                    finding("xref", "reference 写单源声明", "warn", path=str(path.relative_to(root)), detail=detail)
                )
    if not rows:
        rows.append(finding("xref", "引用结构", "pass"))
    return rows


SECTIONS = {
    "config": scan_config,
    "memory": scan_memory,
    "rules": scan_rules,
    "scripts": scan_scripts,
    "docs": scan_docs,
    "hooks": scan_hooks,
    "version": scan_version,
    "links": scan_links,
    "xref": scan_xref,
}


def main(argv=None):
    """扫描入口。返回 0 扫描完成，2 用法或根目录不可用。"""
    parser = argparse.ArgumentParser(description="harness 确定性扫描")
    parser.add_argument("--root", default=".", help="项目根，缺省当前目录")
    parser.add_argument("--section", choices=[*SECTIONS, "all"], default="all")
    parser.add_argument("--format", choices=["json", "text"], default="text")
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()
    if not root.is_dir():
        print(f"scan: 项目根不可用：{root}", file=sys.stderr)
        return 2
    chosen = SECTIONS.values() if args.section == "all" else [SECTIONS[args.section]]
    findings = []
    for scan in chosen:
        findings.extend(scan(root))
    counts = {}
    for row in findings:
        counts[row["status"]] = counts.get(row["status"], 0) + 1
    if args.format == "json":
        print(json.dumps({"root": str(root), "counts": counts, "findings": findings}, ensure_ascii=False, indent=2))
    else:
        for row in findings:
            loc = f" {row['path']}" if row["path"] else ""
            detail = f"：{row['detail']}" if row["detail"] else ""
            print(f"[{row['status']}] {row['section']} · {row['check']}{loc}{detail}")
        summary = "，".join(f"{key} {value}" for key, value in sorted(counts.items()))
        print(f"合计 {len(findings)} 项（{summary}）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
