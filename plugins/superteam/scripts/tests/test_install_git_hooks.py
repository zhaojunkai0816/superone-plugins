"""install-git-hooks.py 与 githooks 模板单测——走真实命令行入口（subprocess）。

覆盖安装器的路径守卫（不向项目外写 hook）与 pre-commit 转发模板的退出码传递。
守卫用例用 --dry-run 钉住（不落盘），拒绝写入的用例真跑以证明目标目录未被写；
模板用例按安装器的同款替换规则渲染后真跑 /bin/sh。

运行: python3 -m unittest discover plugins/superteam/scripts/tests
"""

import os
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

AINMM = Path(__file__).resolve().parents[2]
INIT_SCRIPTS = AINMM / "scripts"
INSTALLER = INIT_SCRIPTS / "install-git-hooks.py"
PRE_COMMIT_TMPL = AINMM / "assets" / "templates" / "githooks" / "pre-commit.tmpl"
VERSION_GATE_LINE = 'bash "$root/scripts/version-gate.sh"'
NO_VERSION_GATE_LINE = "# version 门禁未启用（项目未装 version-gate.sh）"


def isolated_git_env(base):
    """隔离系统级与全局级 git 配置：全局配置指向临时文件，由用例自行写入。"""
    env = dict(os.environ, GIT_CONFIG_NOSYSTEM="1")
    global_cfg = Path(base) / "gitconfig-global"
    global_cfg.touch()
    # git ≥ 2.46 只认 GIT_CONFIG_GLOBAL；2.32 至 2.45 只认带 _PATH 的旧名，两个都设。
    env["GIT_CONFIG_GLOBAL"] = str(global_cfg)
    env["GIT_CONFIG_GLOBAL_PATH"] = str(global_cfg)
    return env, global_cfg


def run_installer(*argv, cwd, env):
    """跑安装器，返回 (退出码, 合并输出)。"""
    proc = subprocess.run(
        [sys.executable, str(INSTALLER), *argv], cwd=cwd, env=env, capture_output=True, text=True, timeout=60
    )
    return proc.returncode, proc.stdout + proc.stderr


def git(*argv, cwd, env):
    """在 cwd 跑 git 子命令，失败即抛。"""
    subprocess.run(["git", *argv], cwd=cwd, env=env, check=True, capture_output=True, text=True, timeout=60)


def toplevel(cwd, env):
    """取 cwd 所在 git 仓的根（realpath，macOS 临时目录 /var → /private/var）。"""
    proc = subprocess.run(
        ["git", "rev-parse", "--show-toplevel"],
        cwd=cwd,
        env=env,
        check=True,
        capture_output=True,
        text=True,
        timeout=60,
    )
    return Path(proc.stdout.strip())


def write_exec(path, body):
    """写 LF 文本并加执行位。"""
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(body)
    path.chmod(path.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)


class _RepoCase(unittest.TestCase):
    """建一个隔离的临时 git 仓。"""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.env, self.global_cfg = isolated_git_env(self.base)
        self.project = self.base / "project"
        self.project.mkdir()
        git("init", "-q", cwd=self.project, env=self.env)
        self.root = toplevel(self.project, env=self.env)


class InstallerPathGuardTests(_RepoCase):
    """安装器只向项目内写 hook，越界与无处可装一律按前置错误退出 2。"""

    def test_default_hooks_dir_is_git_hooks(self):
        """未配 hooksPath 时落 <root>/.git/hooks。"""
        rc, out = run_installer("--project", str(self.project), "--dry-run", cwd=self.base, env=self.env)
        self.assertEqual(rc, 0, out)
        self.assertIn("hook 目录：%s" % (self.root / ".git" / "hooks"), out)

    def test_local_hooks_path_inside_project_is_used(self):
        """项目内 core.hooksPath 照常使用。"""
        git("config", "--local", "core.hooksPath", ".githooks", cwd=self.project, env=self.env)
        rc, out = run_installer("--project", str(self.project), "--dry-run", cwd=self.base, env=self.env)
        self.assertEqual(rc, 0, out)
        self.assertIn("hook 目录：%s" % (self.root / ".githooks"), out)

    def test_global_hooks_path_outside_project_is_refused(self):
        """全局 hooksPath 指向项目外时退出 2，且不向该目录写任何 hook。"""
        outside = self.base / "global-hooks"
        outside.mkdir()
        self.global_cfg.write_text("[core]\n\thooksPath = {}\n".format(outside), encoding="utf-8")
        rc, out = run_installer("--project", str(self.project), cwd=self.base, env=self.env)
        self.assertEqual(rc, 2, out)
        self.assertIn("不在项目内", out)
        self.assertEqual(list(outside.iterdir()), [])

    def test_husky_relative_path_resolves_against_project_root(self):
        """--husky 相对路径按项目根解析，不按进程 cwd。"""
        rc, out = run_installer(
            "--project", str(self.project), "--husky", "web/.husky", "--dry-run", cwd=self.base, env=self.env
        )
        self.assertEqual(rc, 0, out)
        self.assertIn("hook 目录：%s" % (self.root / "web" / ".husky"), out)

    def test_non_git_directory_is_refused(self):
        """非 git 目录退出 2，不造 .git 目录。"""
        plain = self.base / "plain"
        plain.mkdir()
        rc, out = run_installer("--project", str(plain), "--dry-run", cwd=self.base, env=self.env)
        self.assertEqual(rc, 2, out)
        self.assertIn("不是 git 仓库", out)
        self.assertFalse((plain / ".git").exists())


class PreCommitTemplateTests(_RepoCase):
    """pre-commit 转发模板：任一门禁失败即非零退出，不被后续命令的成功覆盖。"""

    def _install_gates(self, gate_rc, version_rc):
        """落两个退出码可控的门禁桩脚本。"""
        scripts = self.root / "scripts"
        scripts.mkdir(exist_ok=True)
        write_exec(scripts / "commit-gate.sh", f"#!/bin/sh\nexit {gate_rc}\n")
        if version_rc is not None:
            write_exec(scripts / "version-gate.sh", f"#!/bin/sh\nexit {version_rc}\n")

    def _run_hook(self, extra):
        """按安装器同款规则渲染 pre-commit 并执行，返回退出码。"""
        hook = self.root / "pre-commit"
        write_exec(hook, PRE_COMMIT_TMPL.read_text(encoding="utf-8").replace("{{PRE_COMMIT_EXTRA}}", extra))
        return subprocess.run(
            ["/bin/sh", str(hook)], cwd=self.root, env=self.env, capture_output=True, text=True, timeout=60
        ).returncode

    def test_gate_failure_blocks_when_version_gate_passes(self):
        """commit-gate 失败、version-gate 成功时仍须拦下提交。"""
        self._install_gates(gate_rc=1, version_rc=0)
        self.assertNotEqual(self._run_hook(VERSION_GATE_LINE), 0)

    def test_version_gate_failure_blocks(self):
        """commit-gate 通过、version-gate 失败时拦下提交。"""
        self._install_gates(gate_rc=0, version_rc=1)
        self.assertNotEqual(self._run_hook(VERSION_GATE_LINE), 0)

    def test_all_gates_pass_exits_zero(self):
        """两道门禁都通过时放行。"""
        self._install_gates(gate_rc=0, version_rc=0)
        self.assertEqual(self._run_hook(VERSION_GATE_LINE), 0)

    def test_gate_failure_blocks_without_version_gate(self):
        """未启用版本门禁时 commit-gate 失败照常拦下。"""
        self._install_gates(gate_rc=1, version_rc=None)
        self.assertNotEqual(self._run_hook(NO_VERSION_GATE_LINE), 0)
