#!/usr/bin/env python3
"""项目初始化 Git hook 安装器：把门禁脚本落到项目 scripts/、薄转发 hook 装进 .git/hooks（或 husky）。

设计：hook 接线维护在本插件的 assets/templates/githooks/*.tmpl（薄转发，几行），门禁逻辑本体是
assets/scripts 下的 commit-gate.sh / check-ai-signature.sh / provenance.mjs；
provenance.mjs 随本脚本一并落项目 scripts/，供 check-ai-signature.sh
按同目录解析——git hook 环境不注入 CLAUDE_PLUGIN_ROOT）。本脚本复制模板 + 渲染转发 hook + chmod，
替代手工接线。装完自检 project.yaml 的 provenance 开关：脚本装了但配置没开时打印提示（不失败）。
跨平台（Windows/macOS/Linux）：纯 Python，文件 LF，chmod 失败不报错
（Windows Git Bash 下 sh 仍可执行）。

用法：
  python3 install-git-hooks.py [--project ROOT] [--husky DIR] [--force] [--dry-run]
退出码：0 成功 / 1 部分被跳过（目标已存在且非本工具生成、未加 --force）/ 2 用法或前置错误。
"""

import argparse
import contextlib
import os
import subprocess
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
NORMS_SCRIPTS = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "assets", "scripts"))
GITHOOKS_TPL = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "assets", "templates", "githooks"))
GATE_SCRIPTS = ("commit-gate.sh", "check-ai-signature.sh")
EXTRA_SCRIPTS = ((os.path.join(NORMS_SCRIPTS, "provenance.mjs"), "provenance.mjs"),)


def _run(args):
    """跑子命令取 stdout（失败返回空串）。"""
    try:
        return subprocess.run(args, capture_output=True, text=True, timeout=10).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def _git_root(project):
    """项目 git 根；非 git 仓返回空串（调用方按前置错误退出）。"""
    return _run(["git", "-C", project, "rev-parse", "--show-toplevel"])


def _hooks_dir(root):
    """Hook 安装目录：优先 git core.hooksPath，否则 <root>/.git/hooks。"""
    hp = _run(["git", "-C", root, "config", "--get", "core.hooksPath"])
    if hp:
        return os.path.abspath(hp if os.path.isabs(hp) else os.path.join(root, hp))
    return os.path.join(root, ".git", "hooks")


def _inside(root, path):
    """判断 path 是否落在 root 内（解析符号链接后比较；跨盘符视为不在内）。"""
    root_real = os.path.realpath(root)
    try:
        return os.path.commonpath([root_real, os.path.realpath(path)]) == root_real
    except ValueError:
        return False


def _read(path):
    """读文本（LF 归一）。"""
    with open(path, encoding="utf-8") as f:
        return f.read()


def _provenance_enabled(root):
    """读项目 provenance 开关：True / False；CLI 不可用返回 None（不误报）。"""
    bin_name = os.environ.get("NEXUSOPS_RULES_BIN", "nexusops-plugins")
    try:
        result = subprocess.run(
            [bin_name, "config", "nexusops.rules.provenance.enabled"],
            cwd=root,
            capture_output=True,
            text=True,
            timeout=5,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if result.returncode != 0:
        return False
    return result.stdout.strip() == "true"


def _write_exec(path, body, dry_run):
    """写文件（LF）+ 尽力 chmod +x；dry_run 只打印。"""
    if dry_run:
        print("  [dry-run] 写入 {}".format(path))
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(body)
    with contextlib.suppress(OSError):  # Windows 上 chmod 受限，Git Bash 下 sh 仍可执行
        os.chmod(path, 0o755)


def _copy_script(src, name, project_scripts, force, dry_run):
    """复制脚本到项目 scripts/（已存在且未 force 跳过）。返回 True=写入/已就位。"""
    if not os.path.isfile(src):
        print("  [FAIL] 门禁脚本缺失：{}".format(src))
        return False
    dst = os.path.join(project_scripts, name)
    if os.path.exists(dst) and not force:
        print("  - 跳过已有脚本（--force 覆盖）：{}".format(dst))
        return True
    _write_exec(dst, _read(src), dry_run)
    print("  + 门禁脚本：{}".format(dst))
    return True


def _copy_gate(src_name, project_scripts, force, dry_run):
    """复制门禁脚本模板到项目 scripts/（已存在且未 force 跳过）。返回 True=写入/已就位。"""
    return _copy_script(os.path.join(NORMS_SCRIPTS, src_name), src_name, project_scripts, force, dry_run)


def _looks_generated(existing, tpl_body):
    """既有 hook 含模板的转发命令即视为本工具生成（不依赖溯源注释）。"""
    for line in tpl_body.splitlines():
        stripped = line.strip()
        if stripped.startswith('bash "$root/scripts/'):
            return stripped in existing
    return False


def _render_hook(tpl_name, hook_dir, extra, force, dry_run):
    """渲染薄转发 hook 到 hook_dir（生成物可覆盖；非本工具生成且未 force 跳过）。"""
    tpl = os.path.join(GITHOOKS_TPL, tpl_name + ".tmpl")
    if not os.path.isfile(tpl):
        print("  [FAIL] hook 模板缺失：{}".format(tpl))
        return False
    hook_name = tpl_name
    dst = os.path.join(hook_dir, hook_name)
    tpl_body = _read(tpl)
    if os.path.exists(dst) and not force:
        try:
            if not _looks_generated(_read(dst), tpl_body):
                print("  - 跳过既有 hook（非本工具生成，加 --force 覆盖）：{}".format(dst))
                return False
        except OSError:
            return False
    marker = "{{PRE_COMMIT_EXTRA}}" if "{{PRE_COMMIT_EXTRA}}" in tpl_body else "{{POST_COMMIT_EXTRA}}"
    body = tpl_body.replace(marker, extra)
    _write_exec(dst, body, dry_run)
    print("  + hook：{}".format(dst))
    return True


def main(argv):
    """解析参数并安装门禁脚本 + 转发 hook。"""
    ap = argparse.ArgumentParser(prog="install-git-hooks.py", description="项目初始化 Git hook 安装器")
    ap.add_argument("--project", default=os.getcwd(), help="消费项目根（默认当前目录）")
    ap.add_argument("--husky", default=None, help="husky hook 目录（如 web/.husky）；缺省装 .git/hooks")
    ap.add_argument("--force", action="store_true", help="覆盖已存在的脚本与 hook")
    ap.add_argument("--dry-run", action="store_true", help="只打印动作，不落盘")
    ns = ap.parse_args(argv)

    root = _git_root(ns.project)
    if not root:
        print("[FAIL] 前置错误：{} 不是 git 仓库或路径不存在，无处安装 git hook。".format(ns.project))
        return 2
    project_scripts = os.path.join(root, "scripts")
    if ns.husky:
        # --husky 相对路径按项目根解析，不按进程 cwd（调用方 cwd 不一定是项目根）
        hook_dir = ns.husky if os.path.isabs(ns.husky) else os.path.join(root, ns.husky)
    else:
        hook_dir = _hooks_dir(root)
        if not _inside(root, hook_dir):
            print("[FAIL] 前置错误：hooks 目录不在项目内：{}".format(hook_dir))
            print(
                "  core.hooksPath 来自全局或上层配置。在本项目执行 "
                "git config --local core.hooksPath <项目内目录>，或传 --husky <目录>；本工具不向项目外写 hook。"
            )
            return 2
    print("项目根：{}".format(root))
    print("门禁脚本：{}".format(project_scripts))
    print("hook 目录：{}".format(hook_dir))

    ok = True
    for name in GATE_SCRIPTS:
        ok = _copy_gate(name, project_scripts, ns.force, ns.dry_run) and ok
    for src, name in EXTRA_SCRIPTS:
        ok = _copy_script(src, name, project_scripts, ns.force, ns.dry_run) and ok

    has_version = os.path.isfile(os.path.join(project_scripts, "version-gate.sh"))
    if has_version:
        pre_extra = 'bash "$root/scripts/version-gate.sh"'
    else:
        pre_extra = "# version 门禁未启用（项目未装 version-gate.sh）"
    post_extra = "# 无附加后置动作"

    ok = _render_hook("pre-commit", hook_dir, pre_extra, ns.force, ns.dry_run) and ok
    ok = _render_hook("commit-msg", hook_dir, "", ns.force, ns.dry_run) and ok
    ok = _render_hook("post-commit", hook_dir, post_extra, ns.force, ns.dry_run) and ok

    if _provenance_enabled(root) is False:
        print(
            "提示：溯源脚本已装但 project.yaml 未开 rules.provenance.enabled，"
            "提交不会带 Provenance-Session；补上该键后生效。"
        )

    print("完成：门禁脚本 + pre-commit / commit-msg / post-commit 转发 hook。")
    return 0 if ok else 1


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except SystemExit:
        raise
    except Exception as e:  # noqa: BLE001 —— 工具脚本如实报错给排查方向
        sys.stderr.write("install-git-hooks.py 失败：{}\n".format(e))
        sys.exit(2)
