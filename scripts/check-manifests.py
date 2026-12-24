#!/usr/bin/env python3
"""校验 marketplace.json 与 plugins/ 下 plugin.json 一致，并查必载 skill 的插件是否在 dependencies（跨市场依赖写 {name, marketplace}）。

用法：python3 scripts/check-manifests.py（仓库根执行）
退出码：0 一致；1 有问题。
"""

import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MARKETPLACE = os.path.join(ROOT, ".claude-plugin", "marketplace.json")
# 团队市场只有自研插件，统一放 plugins/
PLUGIN_ROOTS = ("plugins",)
MANDATORY_RE = re.compile(r"必载|MANDATORY")
OPTIONAL_MARK_RE = re.compile(r"已装|未装|可选")
SKILL_REF_RE = re.compile(r"(?<![A-Za-z0-9_/.:\-])([a-z][a-z0-9-]*):([a-z][a-z0-9-]*)(?![\w*])")
# 与插件名同形但不是 skill 引用的记号（Go 指令、Maven goal 前缀）
NON_SKILL_TOKENS = {"go:embed", "go:generate", "jacoco:check", "jacoco:report", "jacoco:prepare-agent"}
PLUGIN_TEXT_GLOBS = ("agents/**/*.md", "commands/**/*.md", "skills/**/*.md")


def skill_names_by_plugin(root_name: str) -> dict:
    """按插件名索引 skills/ 下的 SKILL.md 所在目录名。"""
    names: dict = {}
    for skill_md in glob.glob(os.path.join(ROOT, root_name, "*", "skills", "**", "SKILL.md"), recursive=True):
        parts = os.path.relpath(skill_md, os.path.join(ROOT, root_name)).replace(os.sep, "/").split("/")
        names.setdefault(parts[0], set()).add(parts[2])
    return names


def mandatory_dep_hints(name: str, root_name: str, pj: dict, skills: dict) -> list:
    """找出正文写成必载、所属插件却未声明依赖的 skill，返回提示行。"""
    declared = {item if isinstance(item, str) else item.get("name") for item in pj.get("dependencies", [])}
    hints = {}
    for pattern in PLUGIN_TEXT_GLOBS:
        for path in sorted(glob.glob(os.path.join(ROOT, root_name, name, pattern), recursive=True)):
            try:
                with open(path, encoding="utf-8") as f:
                    lines = f.read().splitlines()
            except OSError:
                continue
            rel = os.path.relpath(path, os.path.join(ROOT, root_name, name))
            for lineno, line in enumerate(lines, 1):
                if not MANDATORY_RE.search(line) or OPTIONAL_MARK_RE.search(line):
                    continue
                for match in SKILL_REF_RE.finditer(line):
                    plugin, skill = match.group(1), match.group(2)
                    if plugin == name or match.group(0) in NON_SKILL_TOKENS:
                        continue
                    if skill in skills.get(plugin, set()) and plugin not in declared:
                        hints.setdefault(f"{plugin}:{skill}", f"{rel}:{lineno}")
    return [f"[{name}] 必载 skill「{ref}」所属插件未进 dependencies（{where}）" for ref, where in sorted(hints.items())]


def main() -> int:
    """校验 plugin.json ↔ marketplace.json 一致性并输出明细；返回进程退出码（0 一致 / 1 有问题）。"""
    problems = []

    try:
        with open(MARKETPLACE, encoding="utf-8") as f:
            marketplace = json.load(f)
    except Exception as e:  # noqa: BLE001
        print(f"[FAIL] marketplace.json 解析失败: {e}")
        return 1

    mk = {p["name"]: p for p in marketplace.get("plugins", [])}

    # 收集磁盘插件：目录名 -> (plugin.json 内容, 所属根目录)
    on_disk = {}
    for root_name in PLUGIN_ROOTS:
        root_dir = os.path.join(ROOT, root_name)
        if not os.path.isdir(root_dir):
            continue
        for d in sorted(os.listdir(root_dir)):
            pj_path = os.path.join(root_dir, d, ".claude-plugin", "plugin.json")
            if not os.path.isfile(pj_path):
                continue
            try:
                with open(pj_path, encoding="utf-8") as f:
                    pj = json.load(f)
            except Exception as e:  # noqa: BLE001
                problems.append(f"[{d}] plugin.json 解析失败: {e}")
                continue
            if d in on_disk:
                problems.append(f"[{d}] 同时出现在 plugins/ 与 external_plugins/，插件名必须唯一")
                continue
            on_disk[d] = (pj, root_name)
            name = pj.get("name", d)
            if name != d:
                problems.append(f"[{d}] plugin.json name={name!r} 与目录名不一致")
            entry = mk.get(name)
            if entry is None:
                problems.append(f"[{name}] 磁盘有 plugin.json 但 marketplace 未注册")
                continue
            expected_source = f"./{root_name}/{d}"
            if entry.get("source") != expected_source:
                problems.append(f"[{name}] source 应为 {expected_source}，实际 {entry.get('source')!r}")
            for field in ("version", "description"):
                pv, mv = pj.get(field), entry.get(field)
                if pv != mv:
                    problems.append(f"[{name}] {field} 漂移: plugin.json={pv!r} vs marketplace={mv!r}")
            # 描述过期：已用 userConfig 的插件不得再声称凭据放 ~/.claude/.env
            desc = pj.get("description") or ""
            if pj.get("userConfig") and ".claude/.env" in desc:
                problems.append(f"[{name}] 描述仍写 ~/.claude/.env，但插件已用 userConfig——改为 /config 面板/安全存储")

    # 僵尸条目：marketplace 注册但磁盘没有
    for name in mk:
        if name not in on_disk and not any(os.path.isdir(os.path.join(ROOT, r, name)) for r in PLUGIN_ROOTS):
            problems.append(f"[{name}] marketplace 注册但磁盘无 plugins/{name}/ 或 external_plugins/{name}/")

    if problems:
        print(f"[FAIL] {len(problems)} 处不一致：")
        for p in problems:
            print(f"  - {p}")
        return 1
    print(f"[PASS] {len(on_disk)} 个插件 plugin.json ↔ marketplace.json 逐字一致，无僵尸/漏注册条目")
    hints = []
    for root_name in PLUGIN_ROOTS:
        skills = skill_names_by_plugin(root_name)
        for d, (pj, owner) in sorted(on_disk.items()):
            if owner == root_name and not os.path.isfile(os.path.join(ROOT, root_name, d, "upstream.json")):
                hints += mandatory_dep_hints(d, root_name, pj, skills)
    if hints:
        print(f"[WARN] {len(hints)} 条提醒（必载 skill 所属插件未进 dependencies，不阻塞）：")
        for h in hints:
            print(f"  - {h}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
