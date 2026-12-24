#!/usr/bin/env python3
"""知识库正文审计候选定位器：只给候选，不做违规判定。

为什么是「候选」：长块、标题长度、行内路径、墓碑句这类判定依赖上下文语义，
固定阈值与词表判不准。本脚本只把可能要看的位置列出来，是否违规、怎么改由
模型按 `superteam:project-knowledge` 的 prose-audit 判据逐条决定。

用法：
  python3 prose_candidates.py [--root <项目根>] [--docs-root docs]
                              [--scope <相对路径>] [--exclude <glob>]...
                              [--format json|text]

退出码：0 扫描完成（不代表有或没有问题）；2 用法错误或根目录不可用。
配置：豁免与墓碑豁免经 `nexusops-plugins config` 读取，脚本不解析 YAML；CLI 缺失时
按无豁免继续扫描，并在输出里标 config=missing。
"""

import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

SCAN_SKIP_DIRS = {
    ".git",
    ".claude",
    ".qoder",
    "node_modules",
    "dist",
    "target",
    "__pycache__",
    ".venv",
    "venv",
}

# 与 CLI 历史口径一致的阈值；只用于挑候选，不构成判定。
BLOCK_CHARS = 500
HEADING_CHARS = 50
INLINE_ENUM_MIN = 150
NESTED_PAREN = 2

DEFAULT_TOMBSTONE_HEADINGS = (
    "状态与后续",
    "状态",
    "演进史",
    "变更记录",
    "变更史",
    "来源",
    "来源与致谢",
    "整合来源",
    "整合",
)

TOMBSTONE_HARD = re.compile(r"已退役|原插件已删除|原插件已退役|入口退役")
TOMBSTONE_ORIG = re.compile(r"（原(?:名)? [^）]{1,60}）|\(原(?:名)? [^)]{1,60}\)")
TOMBSTONE_WORD = re.compile(r"已废弃|已弃用|不再使用|已迁移|已并入|deprecated", re.I)
DECISIONS_LINK = re.compile(r"\]\(decisions/")
CIRCLED = re.compile(r"[①②③④⑤⑥⑦⑧⑨⑩]")
ROOT_INDEX_HEADING = re.compile(r"^#{2,6}\s*(现有文档|文档索引|文件索引|目录索引|索引)\s*$")
HEADING = re.compile(r"^(#{1,6})\s+(.*)$")
LIST_ITEM = re.compile(r"^(\s*)([-*+]|\d+[.)])\s+")
INLINE_CODE = re.compile(r"`[^`\n]*`")
INLINE_CODE_SPAN = re.compile(r"`([^`\n]+)`")
LINK = re.compile(r"!?\[[^\]]*\]\([^)]*\)")
LINK_TARGET = re.compile(r"\]\([^)]*\)")


def parse_args(argv):
    """解析命令行参数。"""
    parser = argparse.ArgumentParser(description="知识库正文审计候选定位（只定位，不判定）")
    parser.add_argument("--root", default=".", help="项目根（默认当前目录）")
    parser.add_argument("--docs-root", default="docs", help="docs 根相对路径（默认 docs）")
    parser.add_argument("--scope", default="", help="只扫该相对路径（文件或目录）")
    parser.add_argument("--exclude", action="append", default=[], help="排除 glob，可重复")
    parser.add_argument("--format", choices=("json", "text"), default="json", help="输出格式")
    return parser.parse_args(argv)


def run_cli(root, dot_path):
    """经 nexusops-plugins config 读配置；CLI 缺失或失败返回 None。"""
    if shutil.which("nexusops-plugins") is None:
        return None
    try:
        proc = subprocess.run(
            ["nexusops-plugins", "config", dot_path, "--format", "json"],
            cwd=str(root),
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
    except OSError:
        return None
    if proc.returncode != 0 or not proc.stdout.strip():
        return None
    try:
        return json.loads(proc.stdout)
    except json.JSONDecodeError:
        return None


def glob_regex(pattern):
    """把 `*` / `**` / `?` 的 glob 转成正则；`dir/**` 同时匹配目录本身。"""
    out = ["^"]
    index = 0
    while index < len(pattern):
        char = pattern[index]
        if char == "*":
            if pattern.startswith("**/", index):
                out.append("(?:.*/)?")
                index += 3
                continue
            if pattern.startswith("**", index):
                out.append(".*")
                index += 2
                continue
            out.append("[^/]*")
            index += 1
            continue
        if char == "?":
            out.append("[^/]")
            index += 1
            continue
        out.append(re.escape(char))
        index += 1
    out.append("$")
    return re.compile("".join(out))


def matches_glob(rel_path, pattern):
    """路径命中 glob；`dir/**` 也匹配 `dir` 本身。"""
    if glob_regex(pattern).match(rel_path):
        return True
    return pattern.endswith("/**") and glob_regex(pattern[:-3]).match(rel_path)


def load_exemptions(root):
    """读统一豁免与墓碑豁免；返回条目列表与墓碑配置。"""
    raw = run_cli(root, "nexusops.exemptions")
    entries = []
    tombstone = {"headings": list(DEFAULT_TOMBSTONE_HEADINGS), "skip_decisions_link": True}
    if isinstance(raw, dict):
        ignore = raw.get("ignore")
        if isinstance(ignore, list):
            for item in ignore:
                if not isinstance(item, dict):
                    continue
                rule = item.get("rule")
                paths = item.get("paths")
                if not isinstance(rule, str) or not rule.strip():
                    continue
                if not isinstance(paths, list):
                    continue
                patterns = [p for p in paths if isinstance(p, str) and p.strip()]
                if patterns:
                    entries.append((rule.strip(), patterns))
        docs_cfg = raw.get("docs")
        if isinstance(docs_cfg, dict):
            tomb = docs_cfg.get("tombstone")
            if isinstance(tomb, dict):
                headings = tomb.get("exempt_headings")
                if isinstance(headings, list):
                    cleaned = [h for h in headings if isinstance(h, str) and h.strip()]
                    if cleaned:
                        tombstone["headings"] = cleaned
                if isinstance(tomb.get("skip_decisions_link"), bool):
                    tombstone["skip_decisions_link"] = tomb["skip_decisions_link"]
    return entries, tombstone


def is_exempted(rule_id, rel_path, exemptions):
    """规则 + 路径命中豁免。"""
    for rule, patterns in exemptions:
        if rule != rule_id:
            continue
        if any(matches_glob(rel_path, pattern) for pattern in patterns):
            return True
    return False


def is_excluded(rel_path, excludes):
    """命中 --exclude 或跳过目录。"""
    parts = rel_path.split("/")
    if any(part in SCAN_SKIP_DIRS for part in parts[:-1]):
        return True
    return any(matches_glob(rel_path, pattern) for pattern in excludes)


def visible_chars(text):
    """去掉链接目标与空白后的可见字符数。"""
    without_targets = LINK_TARGET.sub("]", text)
    without_urls = re.sub(r"https?://\S+", "", without_targets)
    return len(re.sub(r"\s+", "", without_urls))


def has_nested_paren(text):
    """行内代码之外出现 ≥2 层全角括号。"""
    depth = 0
    for char in INLINE_CODE.sub("", text):
        if char == "（":
            depth += 1
            if depth >= NESTED_PAREN:
                return True
        elif char == "）":
            depth = max(0, depth - 1)
    return False


def path_like(raw):
    """行内代码是否呈仓内相对路径形态。"""
    value = raw.strip()
    if value == "" or " " in value:
        return False
    if value.startswith("/") or re.match(r"^[a-z][a-z0-9+.-]*:", value, re.I):
        return False
    segments = [seg for seg in value.split("/") if seg not in ("", ".")]
    return len(segments) >= 2


def resolve_existing(raw, bases):
    """把行内代码路径解析到存在的文件；失败返回 None。"""
    target = raw.strip().split("#")[0].split("?")[0]
    target = re.sub(r":\d+(?:-\d+)?$", "", target)
    if target == "":
        return None
    for base in bases:
        candidate = (base / target).resolve()
        if candidate.is_file():
            return candidate
    return None


def git_ignored(root, files):
    """Git check-ignore 命中的绝对路径集合；失败 fail-open 返回空集。"""
    if not files or shutil.which("git") is None:
        return set()
    try:
        proc = subprocess.run(
            ["git", "-C", str(root), "check-ignore", "--stdin", "-z"],
            input="\0".join(str(item) for item in files),
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
    except OSError:
        return set()
    if proc.returncode != 0 or not proc.stdout:
        return set()
    return {item for item in proc.stdout.split("\0") if item}


def iter_markdown(root, docs_root, scope, excludes):
    """遍历待扫 Markdown，返回 (绝对路径, 相对路径)。"""
    base = (root / scope).resolve() if scope else (root / docs_root).resolve()
    if base.is_file():
        files = [base]
    elif base.is_dir():
        files = sorted(base.rglob("*.md"))
    else:
        return []
    found = []
    for path in files:
        try:
            rel = path.resolve().relative_to(root.resolve()).as_posix()
        except ValueError:
            continue
        if is_excluded(rel, excludes):
            continue
        found.append((path.resolve(), rel))
    return found


def scan_document(path, rel, root, docs_root, tombstone_cfg):
    """单篇候选：返回候选列表。"""
    text = path.read_text(encoding="utf-8", errors="replace")
    lines = text.split("\n")
    start = 0
    if lines and lines[0].strip() == "---":
        for index in range(1, len(lines)):
            if lines[index].strip() == "---":
                start = index + 1
                break

    candidates = []

    def add(kind, rule, line, message):
        candidates.append({"kind": kind, "rule": rule, "file": rel, "line": line, "detail": message})

    docs_root_path = (root / docs_root).resolve()
    prefix = f"{docs_root}/"
    doc_group = ""
    if rel.startswith(prefix):
        rest = rel[len(prefix) :].split("/")
        doc_group = rest[0] if len(rest) > 1 else ""
    in_fence = False
    paragraph = []
    paragraph_start = 0
    exempt_heading = re.compile(
        "^(?:{})(?:[（(：:·\\s]|$)".format("|".join(re.escape(name) for name in tombstone_cfg["headings"]))
    )
    skip_tombstone = False
    for offset in range(start, len(lines)):
        raw = lines[offset]
        stripped = raw.strip()
        line_no = offset + 1

        def flush_paragraph(start):
            if not paragraph:
                return
            body = " ".join(paragraph)
            chars = visible_chars(body)
            if chars > BLOCK_CHARS:
                add(
                    "long-block",
                    "docs-prose-structure",
                    start,
                    f"正文块 {chars} 字 > {BLOCK_CHARS}，确认是否该拆小节或列表",
                )
            if chars >= INLINE_ENUM_MIN and (body.count("；") >= 3 or len(CIRCLED.findall(body)) >= 2):
                add(
                    "inline-enum",
                    "docs-prose-layout",
                    start,
                    "段落内联枚举，确认是否该改成列表",
                )
            paragraph.clear()

        if stripped.startswith("```") or stripped.startswith("~~~"):
            flush_paragraph(paragraph_start)
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        if stripped == "":
            flush_paragraph(paragraph_start)
            continue
        heading = HEADING.match(stripped)
        if heading is not None:
            flush_paragraph(paragraph_start)
            title = heading.group(2).strip()
            skip_tombstone = exempt_heading.match(title) is not None
            if len(title) > HEADING_CHARS or re.search(r"[。！？]$", title):
                add(
                    "long-heading",
                    "docs-prose-structure",
                    line_no,
                    f"标题 {len(title)} 字，确认是否承载了正文",
                )
            if rel == f"{docs_root}/README.md" and ROOT_INDEX_HEADING.match(stripped):
                add(
                    "root-index",
                    "docs-root-readme-index",
                    line_no,
                    "根 README 出现索引类小节，确认是否在逐文件枚举",
                )
            continue

        item = LIST_ITEM.match(raw)
        if item is not None:
            flush_paragraph(paragraph_start)
            continue

        if has_nested_paren(raw):
            add("nested-parens", "docs-prose-structure", line_no, "嵌套全角括号 ≥2 层")

        if doc_group != "references":
            for span in INLINE_CODE_SPAN.finditer(LINK.sub(" ", raw)):
                value = span.group(1)
                if not path_like(value):
                    continue
                found = resolve_existing(value, [path.parent, docs_root_path, root])
                if found is None:
                    continue
                add(
                    "inline-path",
                    "docs-file-link",
                    line_no,
                    f"行内代码 `{value.strip()}` 指向仓内文件，确认是否该改成链接",
                )

        if doc_group != "decisions" and not skip_tombstone:
            if TOMBSTONE_HARD.search(raw) or TOMBSTONE_ORIG.search(raw):
                add("tombstone", "docs-tombstone", line_no, "命中墓碑句标记，确认是演进史还是现状")
            elif not (tombstone_cfg["skip_decisions_link"] and DECISIONS_LINK.search(raw)):
                word = TOMBSTONE_WORD.search(raw)
                if word is not None:
                    add(
                        "deprecated-word",
                        "docs-deprecated-word",
                        line_no,
                        f"命中「{word.group(0)}」，确认是本仓演进史还是外部弃用知识",
                    )

        if stripped.startswith(">"):
            flush_paragraph(paragraph_start)
            continue
        if not paragraph:
            paragraph_start = line_no
        paragraph.append(stripped)

    flush_paragraph(paragraph_start)
    return candidates


def main(argv=None):
    """入口：扫 docs，输出候选。"""
    args = parse_args(argv)
    root = Path(args.root).resolve()
    if not root.is_dir():
        print(f"根目录不可用：{args.root}", file=sys.stderr)
        return 2
    if not (root / args.docs_root).is_dir() and not args.scope:
        print(f"docs 根不存在：{args.docs_root}（用 --scope 指定范围）", file=sys.stderr)
        return 2

    exemptions, tombstone_cfg = load_exemptions(root)
    files = iter_markdown(root, args.docs_root, args.scope, args.exclude)
    candidates = []
    for path, rel in files:
        candidates.extend(scan_document(path, rel, root, args.docs_root, tombstone_cfg))

    ignored = git_ignored(
        root,
        [(root / item["file"]).resolve() for item in candidates if item["kind"] == "inline-path"],
    )
    kept = []
    exempted = 0
    for item in candidates:
        if item["kind"] == "inline-path" and (root / item["file"]).resolve() in ignored:
            exempted += 1
            continue
        if is_exempted(item["rule"], item["file"], exemptions):
            exempted += 1
            continue
        kept.append(item)

    if args.format == "text":
        for item in kept:
            print(f"{item['rule']}\t{item['file']}:{item['line']}\t{item['kind']}\t{item['detail']}")
        print(f"候选 {len(kept)} 条；已豁免 {exempted} 条；扫描 {len(files)} 篇")
    else:
        print(
            json.dumps(
                {
                    "scanned": len(files),
                    "candidates": kept,
                    "exempted": exempted,
                    "config": "ok" if exemptions or shutil.which("nexusops-plugins") else "missing",
                },
                ensure_ascii=False,
                indent=2,
            )
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
