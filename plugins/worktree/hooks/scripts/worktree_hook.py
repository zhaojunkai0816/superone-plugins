#!/usr/bin/env python3
"""worktree 无状态 hook 引擎。

prewrite (PreToolUse Edit|Write|NotebookEdit)：
    WORKTREE_MAIN_CHECKOUT_MODE=deny 时，主检出写项目内文件直接拦并指路派生 worktree；
    gitignore 路径、linked worktree、项目外路径放行。默认 off。

session (SessionStart)：
    WORKTREE_SESSION_SYNC=off|fetch|ff-only（默认 off）：
    fetch 只更新远端引用，落后时注入提示；ff-only 仅在主检出干净且有 upstream 时 git pull --ff-only，
    脏树 / 分叉 / worktree 内只提示，不自动 merge / rebase / stash。

无状态、不写文件；配置由启动器经 nexusops-plugins env 注入；任何异常静默 exit 0。
用法：python3 worktree_hook.py prewrite|session（由 hooks 启动器调用）。
"""

import json
import os
import re
import subprocess
import sys
from pathlib import Path

GIT_TIMEOUT = 2.0
FETCH_TIMEOUT = 6.0
PULL_TIMEOUT = 8.0


def read_payload() -> dict:
    """读取 stdin JSON；解析失败返回空对象。"""
    try:
        raw = sys.stdin.read().strip()
        data = json.loads(raw) if raw else {}
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def run_git(directory: str | Path, args: list[str], timeout: float = GIT_TIMEOUT) -> str | None:
    """在目录执行 git 命令；失败返回 None。"""
    try:
        proc = subprocess.run(
            ["git", "-C", str(directory), *args],
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    if proc.returncode != 0:
        return None
    return proc.stdout.strip()


def real_path_or(target: str | Path) -> Path:
    """返回真实路径，解析失败退回 resolve。"""
    try:
        return Path(target).resolve(strict=True)
    except OSError:
        return Path(target).resolve()


def canonical_path(target: str | Path) -> Path:
    """规范化路径：解析存在的最近祖先后拼回剩余段（目标文件可能尚未创建）。"""
    path = Path(target).resolve()
    tail: list[str] = []
    current = path
    while not current.exists():
        parent = current.parent
        if parent == current:
            break
        tail.insert(0, current.name)
        current = parent
    real = real_path_or(current)
    return real.joinpath(*tail) if tail else real


def project_root(cwd: str | Path) -> Path | None:
    """项目根：沿 cwd 上溯到 git 仓库根；非 git 返回 None。"""
    top = run_git(cwd, ["rev-parse", "--show-toplevel"])
    return real_path_or(top) if top else None


def checkout_kind(directory: Path) -> str:
    """判定 cwd 是主工作区还是 linked worktree；非 git / 异常返回 unknown。"""
    out = run_git(directory, ["rev-parse", "--git-dir", "--git-common-dir"])
    if not out:
        return "unknown"
    lines = out.splitlines()
    if len(lines) < 2 or not lines[0] or not lines[1]:
        return "unknown"

    def abs_path(raw: str) -> Path:
        path = directory / raw
        try:
            return path.resolve(strict=True)
        except OSError:
            return path.resolve()

    return "main" if abs_path(lines[0]) == abs_path(lines[1]) else "worktree"


def is_ignored_path(directory: Path, abs_path: Path) -> bool:
    """目标路径是否被 git 忽略（协作产物与构建输出可直接写，不触发主工作区写门）。"""
    try:
        proc = subprocess.run(
            ["git", "-C", str(directory), "check-ignore", "-q", "--no-index", "--", str(abs_path)],
            capture_output=True,
            timeout=GIT_TIMEOUT,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    return proc.returncode == 0


def emit_context(event: str, text: str) -> None:
    """输出 additionalContext（SessionStart 协议，exit 0 交付）。"""
    body = {"hookSpecificOutput": {"hookEventName": event, "additionalContext": text}}
    sys.stdout.write(json.dumps(body, ensure_ascii=False) + "\n")


def upstream_state(directory: Path) -> dict | None:
    """取当前分支及其相对 upstream 的 ahead / behind；无 upstream 或 detached 返回 None。"""
    branch = run_git(directory, ["rev-parse", "--abbrev-ref", "HEAD"])
    if not branch or branch == "HEAD":
        return None
    upstream = run_git(directory, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"])
    if not upstream:
        return None
    counts = run_git(directory, ["rev-list", "--left-right", "--count", "HEAD...@{u}"])
    if not counts:
        return None
    parts = counts.split()
    if len(parts) < 2:
        return None
    try:
        ahead, behind = int(parts[0]), int(parts[1])
    except ValueError:
        return None
    return {"branch": branch, "ahead": ahead, "behind": behind}


def prewrite(payload: dict) -> None:
    """主工作区写门：仅 WORKTREE_MAIN_CHECKOUT_MODE=deny 时拦主检出写项目内文件。"""
    mode = str(os.environ.get("WORKTREE_MAIN_CHECKOUT_MODE") or "off").strip().lower()
    if mode != "deny":
        return
    tool_input = payload.get("tool_input")
    tool_input = tool_input if isinstance(tool_input, dict) else {}
    file_value = ""
    for key in ("file_path", "notebook_path", "path", "file"):
        candidate = tool_input.get(key)
        if isinstance(candidate, str) and candidate:
            file_value = candidate
            break
    if not file_value:
        return
    cwd = str(payload.get("cwd") or os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd())
    root = project_root(cwd)
    if root is None:
        return
    file_abs = canonical_path(Path(cwd) / file_value)
    if file_abs == root or not file_abs.is_relative_to(root):
        return
    if checkout_kind(root) != "main":
        return
    if is_ignored_path(root, file_abs):
        return
    rel = file_abs.relative_to(root).as_posix()
    raw_sid = payload.get("session_id") or payload.get("sessionId") or ""
    sid = re.sub(r"[^A-Za-z0-9-]", "", str(raw_sid))
    session_tag = f"session-{sid[:8]}" if sid else "session-<会话前8位>"
    note = (
        f"主工作区是集成检出，不承载写操作：{rel}\n"
        f"先派生 worktree 再改：用 EnterWorktree 工具，name 传 {session_tag}-<任务短名>（如 {session_tag}-fix-login）；"
        f"没有这个工具就 git worktree add -b 同名分支 .claude/worktrees/同名。\n"
        f"已写下的改动一并带过去：优先临时 WIP 提交；必须暂存时用带唯一标记的 git stash push -u -m <标记>，"
        f"进 worktree 后 apply 对应 sha，不用 pop。"
    )
    body = {
        "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": note,
        }
    }
    sys.stdout.write(json.dumps(body, ensure_ascii=False) + "\n")


def session(payload: dict) -> None:
    """会话开始同步：按 WORKTREE_SESSION_SYNC 做安全的 fetch / ff-only 拉取并提示。"""
    sync_mode = str(os.environ.get("WORKTREE_SESSION_SYNC") or "off").strip().lower()
    if sync_mode not in ("fetch", "ff-only"):
        return
    cwd = str(payload.get("cwd") or os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd())
    root = project_root(cwd)
    if root is None:
        return
    if sync_mode == "fetch":
        if run_git(root, ["fetch", "--prune"], FETCH_TIMEOUT) is None:
            return
        state = upstream_state(root)
        if state is None or state["behind"] == 0:
            return
        if state["ahead"] > 0:
            text = (
                f"当前分支 {state['branch']} 与远端已分叉（领先 {state['ahead']}，落后 {state['behind']}）；"
                "请人工确认后 git pull --ff-only 或解决分叉。"
            )
        else:
            text = (
                f"当前分支 {state['branch']} 落后远端 {state['behind']} 个提交，"
                f'开工前先同步：cd "{root}" && git pull --ff-only'
            )
        emit_context("SessionStart", text)
        return
    if checkout_kind(root) != "main":
        return
    if (run_git(root, ["status", "--porcelain"]) or "") != "":
        emit_context("SessionStart", "主工作区有未提交改动，未自动拉取；清理后执行 git pull --ff-only。")
        return
    if upstream_state(root) is None:
        return
    if run_git(root, ["pull", "--ff-only"], PULL_TIMEOUT) is None:
        emit_context("SessionStart", "自动拉取（git pull --ff-only）失败，请手动检查分叉或网络后重试。")


def main() -> int:
    """脚本入口：按子命令分发，任何异常静默放行。"""
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    payload = read_payload()
    try:
        if mode == "prewrite":
            prewrite(payload)
        elif mode == "session":
            session(payload)
    except Exception:  # noqa: BLE001
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
