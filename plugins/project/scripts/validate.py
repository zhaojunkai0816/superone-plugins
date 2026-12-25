#!/usr/bin/env python3
"""项目初始化产物结构校验：AGENTS.md、project-workspace 命令与 project.yaml 必落键。

生成类产物先经 templates.py copy 落骨架、填占位符，再用本脚本确认结构与体量。
占位符判据与 templates.py 一致：尖括号内 1-60 字（剥 HTML 注释后匹配）。
project.yaml 校验经 nexusops-plugins CLI 解析，脚本不自行读 YAML。

用法：
  python3 validate.py agents <AGENTS.md> [--min-lines 100] [--max-lines 200]
  python3 validate.py workspace <project-workspace.md>
  python3 validate.py config <项目根>
退出码：0 通过 / 1 有 ERROR（残留占位符、缺必填节、行数超上限、缺配置键）/ 2 用法或读取错误。
"""

import argparse
import os
import re
import subprocess
import sys

_COMMENT = re.compile(r"<!--.*?-->", re.S)
_FENCED = re.compile(r"```.*?```|~~~.*?~~~", re.S)
_INLINE_CODE = re.compile(r"`[^`\n]+`")
_PLACEHOLDER = re.compile(r"<[^<>\n]{1,60}>")
_ALLOWED_MANUAL = {"<按项目实际填>"}

# AGENTS.md 必填节；条件段（代码探索 / 工作树隔离）允许删除，不列入必填。
AGENTS_SECTIONS = (
    "## 技术栈",
    "## 业务领域",
    "## 目录结构",
    "## 关键编码约定",
    "## 本地开发",
    "## 提交规范",
    "## 禁止事项",
)
# project-workspace 命令步骤固定 1-7；未用到的步骤写「无」或保留检查，不删步骤。
WORKSPACE_SECTIONS = (
    "## 1. 读项目基线",
    "## 2. 环境体检",
    "## 3. 能力清单与安装",
    "## 4. 项目依赖",
    "## 5. 插件补齐",
    "## 6. git hooks",
    "## 7. 收尾复核",
)
WORKSPACE_FRONTMATTER = ("description:", "allowed-tools:")
# project.yaml 必落键：缺键 = 对应 hook / 插件静默失效（如 provenance 缺键提交不带会话 id）。
CONFIG_REQUIRED = (
    "nexusops.project.name",
    "nexusops.rules.provenance.enabled",
    "nexusops.rules.push.protected_branches",
    "nexusops.knowledge.enabled",
)


def _read(path):
    """读文本文件。"""
    with open(path, encoding="utf-8") as f:
        return f.read()


def _scan_placeholders(body):
    """返回 (未填占位符列表, 合法待补齐终态计数)；已剥 HTML 注释与代码段。"""
    cleaned = _INLINE_CODE.sub("", _FENCED.sub("", _COMMENT.sub("", body)))
    hits = _PLACEHOLDER.findall(cleaned)
    unresolved = [h for h in hits if h not in _ALLOWED_MANUAL]
    return unresolved, len(hits) - len(unresolved)


def _placeholders(body):
    """返回正文里未填的占位符列表（已剥 HTML 注释与代码段，排除合法待补齐终态）。"""
    unresolved, _ = _scan_placeholders(body)
    return unresolved


def _line_count(body):
    """统计行数（末尾无换行也计入）。"""
    return body.count("\n") + (0 if body.endswith("\n") else 1)


def _missing_sections(body, required):
    """返回缺失的必填节标题。"""
    return [s for s in required if s not in body]


def cmd_agents(path, min_lines, max_lines):
    """校验 AGENTS.md：必填节、占位符残留、行数上限（低于目标只提示）。"""
    body = _read(path)
    errors = []
    missing = _missing_sections(body, AGENTS_SECTIONS)
    if missing:
        errors.append("缺必填节：{}".format(" / ".join(missing)))
    hits = _placeholders(body)
    if hits:
        errors.append(f"仍有 {len(hits)} 处占位符未填：{' / '.join(hits[:20])}")
    lines = _line_count(body)
    if lines > max_lines:
        errors.append(f"行数 {lines} 超上限 {max_lines}（地图而非手册）")
    elif lines < min_lines:
        print(f"提示：行数 {lines} 低于目标 {min_lines}，检查是否漏填")
    for err in errors:
        sys.stderr.write("ERROR {}\n".format(err))
    if errors:
        return 1
    print(f"AGENTS.md 通过：行数 {lines}，必填节齐，无占位符残留")
    return 0


def cmd_workspace(path):
    """校验 project-workspace 命令：步骤 1-7 齐、frontmatter 键齐、占位符无残留。"""
    body = _read(path)
    errors = []
    if not body.startswith("---"):
        errors.append("缺 frontmatter（文件须以 --- 开头）")
    front = body.split("---", 2)[1] if body.startswith("---") else ""
    missing_keys = [k for k in WORKSPACE_FRONTMATTER if k not in front]
    if missing_keys:
        errors.append("frontmatter 缺键：{}".format(" / ".join(missing_keys)))
    missing = _missing_sections(body, WORKSPACE_SECTIONS)
    if missing:
        errors.append("缺步骤：{}（未用到的步骤写「无」，不删步骤）".format(" / ".join(missing)))
    hits = _placeholders(body)
    if hits:
        errors.append(f"仍有 {len(hits)} 处占位符未填：{' / '.join(hits[:20])}")
    for err in errors:
        sys.stderr.write("ERROR {}\n".format(err))
    if errors:
        return 1
    print("project-workspace 通过：步骤 1-7 齐，frontmatter 键齐，无占位符残留")
    return 0


def _cli_config(root, key):
    """经 nexusops-plugins 取配置值：返回 (状态, 值)；状态 ok / missing / cli-missing。"""
    bin_name = os.environ.get("NEXUSOPS_RULES_BIN", "nexusops-plugins")
    try:
        result = subprocess.run(
            [bin_name, "config", key],
            cwd=root,
            capture_output=True,
            text=True,
            timeout=10,
        )
    except OSError:
        return "cli-missing", ""
    except subprocess.SubprocessError:
        return "missing", ""
    if result.returncode == 0:
        return "ok", result.stdout.strip()
    return "missing", (result.stderr or "").strip()


def cmd_config(root):
    """校验 project.yaml 必落键存在（解析交 CLI，脚本不读 YAML）。"""
    errors = []
    for key in CONFIG_REQUIRED:
        status, value = _cli_config(root, key)
        if status == "cli-missing":
            print("提示：nexusops-plugins 不可用，跳过 project.yaml 配置校验（装团队 CLI 后重跑）")
            return 0
        if status == "ok":
            print("OK {} = {}".format(key, value))
        else:
            errors.append("缺配置：{}（在 project.yaml 补该键）".format(key))
    for err in errors:
        sys.stderr.write("ERROR {}\n".format(err))
    if errors:
        return 1
    print("project.yaml 通过：必落键齐")
    return 0


def main(argv):
    """解析子命令并分派到 agents / workspace / config。"""
    ap = argparse.ArgumentParser(prog="validate.py", description="项目初始化产物结构校验")
    sub = ap.add_subparsers(dest="kind", required=True)
    ag = sub.add_parser("agents", help="校验 AGENTS.md 必填节与行数")
    ag.add_argument("path")
    ag.add_argument("--min-lines", type=int, default=100, help="行数目标下限（低于只提示）")
    ag.add_argument("--max-lines", type=int, default=200, help="行数硬上限（超过退 1）")
    ws = sub.add_parser("workspace", help="校验 project-workspace 命令步骤")
    ws.add_argument("path")
    cf = sub.add_parser("config", help="校验 project.yaml 必落键")
    cf.add_argument("root", nargs="?", default=".", help="项目根（默认当前目录）")
    ns = ap.parse_args(argv)
    try:
        if ns.kind == "agents":
            return cmd_agents(ns.path, ns.min_lines, ns.max_lines)
        if ns.kind == "config":
            return cmd_config(ns.root)
        return cmd_workspace(ns.path)
    except OSError as e:
        sys.stderr.write("读取失败：{}\n".format(e))
        return 2


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except SystemExit:
        raise
    except Exception as e:  # noqa: BLE001 —— 工具脚本如实报错，给排查方向
        sys.stderr.write("validate.py 执行失败：{}\n".format(e))
        sys.exit(2)
