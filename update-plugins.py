#!/usr/bin/env python3
"""更新本机已安装的 nexusops 插件（user / project / local 三种 scope）。

用法：python3 update-plugins.py [插件名...] [--scope user|project|local] [--project <path>]
      [--current] [--dry-run] [--no-refresh] [--prune-disabled]（-h 看完整说明）
退出码：0 成功；1 有更新失败或 claude 不可用。
"""

import argparse
import contextlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

MARKETPLACE = "nexusops-team-plugins"
CONFIG_DIR = Path(os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~/.claude"))
INSTALLED_JSON = CONFIG_DIR / "plugins" / "installed_plugins.json"
USER_SETTINGS = CONFIG_DIR / "settings.json"


def die(message):
    """打印 [FAIL] 并退出 1。"""
    print(f"[FAIL] {message}", file=sys.stderr)
    sys.exit(1)


def claude_bin():
    """定位 claude CLI；缺失直接退出。"""
    path = shutil.which("claude")
    if path is None:
        die("claude CLI 不可用——先安装 / 升级 Claude Code")
    return path


def run_claude(claude, args, cwd=None, parse_json=False):
    """执行 claude 子命令并返回 (退出码, stdout)；parse_json 取最后一行 JSON。"""
    try:
        proc = subprocess.run(
            [claude, *args],
            cwd=cwd,
            capture_output=True,
            text=True,
            stdin=subprocess.DEVNULL,
        )
    except OSError:
        return 1, None
    if parse_json:
        lines = [line for line in proc.stdout.splitlines() if line.strip()]
        if not lines:
            return proc.returncode, None
        try:
            return proc.returncode, json.loads(lines[-1])
        except json.JSONDecodeError:
            return proc.returncode, None
    return proc.returncode, proc.stdout


def prune_stale_record(plugin_id, scope, project):
    """从 installed_plugins.json 摘除一条安装记录（同 id + scope + projectPath），原子写回。"""
    if not INSTALLED_JSON.is_file():
        return True
    try:
        with open(INSTALLED_JSON, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, json.JSONDecodeError):
        return False
    plugins = data.get("plugins")
    if isinstance(plugins, dict) and plugin_id in plugins:
        kept = [
            item
            for item in plugins.get(plugin_id, [])
            if not (item.get("scope", "") == scope and item.get("projectPath", "") == project)
        ]
        if kept:
            plugins[plugin_id] = kept
        else:
            del plugins[plugin_id]
        data["plugins"] = plugins
    tmp_name = None
    try:
        fd, tmp_name = tempfile.mkstemp(dir=str(INSTALLED_JSON.parent), prefix="installed_plugins.")
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
        os.replace(tmp_name, INSTALLED_JSON)
    except OSError:
        if tmp_name is not None:
            with contextlib.suppress(OSError):
                os.unlink(tmp_name)
        return False
    return True


def list_instances(claude, marketplace):
    """读 `claude plugin list --json`，返回 marketplace 下的安装记录列表。"""
    rc, out = run_claude(claude, ["plugin", "list", "--json"])
    if rc != 0:
        die("读取已安装插件失败：claude plugin list")
    try:
        rows = json.loads(out)
    except json.JSONDecodeError:
        die("解析插件列表失败：claude plugin list --json")
    suffix = "@" + marketplace
    result = []
    for row in rows or []:
        plugin_id = row.get("id", "")
        if not isinstance(plugin_id, str) or not plugin_id.endswith(suffix):
            continue
        result.append(
            {
                "id": plugin_id,
                "name": plugin_id.rsplit("@", 1)[0],
                "scope": row.get("scope") or "",
                "project": row.get("projectPath") or "",
                "version": row.get("version") or "?",
            }
        )
    return result


def select_plan(instances, args, cwd, dry, pruned, skipped):
    """按插件名 / scope / 项目过滤并去重，产出待处理计划（含失效记录清理）。"""
    plan = []
    seen = set()
    for item in instances:
        plugin_id, name, scope, project = item["id"], item["name"], item["scope"], item["project"]
        if args.names and name not in args.names:
            continue
        if args.scope and scope not in args.scope:
            continue
        if args.current and scope != "user" and project != cwd:
            continue
        if (
            args.projects
            and scope != "user"
            and not any(project == p or project.startswith(p + "/") for p in args.projects)
        ):
            continue
        key = (plugin_id, scope, project)
        if key in seen:
            continue
        seen.add(key)

        if scope != "user" and not project:
            skipped.append((plugin_id, scope, "安装记录缺少 projectPath"))
            continue
        if project and not os.path.isdir(project):
            if dry:
                skipped.append((plugin_id, scope, f"项目目录不存在：{project}（dry-run，将清理残留安装记录）"))
            elif prune_stale_record(plugin_id, scope, project):
                pruned.append((plugin_id, scope, project))
            else:
                skipped.append(
                    (
                        plugin_id,
                        scope,
                        f"项目目录不存在：{project}；自动清理失败，手删 ~/.claude/plugins/installed_plugins.json 中 "
                        f"{plugin_id}（projectPath 为 {project}）条目",
                    )
                )
            continue
        plan.append({**item, "sortkey": project or "~user"})
    plan.sort(key=lambda item: (item["sortkey"], item["id"]))
    return plan


def report_pruned(pruned):
    """打印已清理的失效安装记录。"""
    if not pruned:
        return
    print()
    print("清理失效安装记录（项目目录已不存在）：")
    for plugin_id, scope, project in pruned:
        print(f"  {'PASS':<6} {plugin_id.rsplit('@', 1)[0]:<18}[{scope:<7}] 已清理（{project}）")


def report_skipped(skipped):
    """打印跳过说明。"""
    if not skipped:
        return
    print()
    print("跳过：")
    for plugin_id, scope, reason in skipped:
        print(f"  {'NOTE':<6} {plugin_id.rsplit('@', 1)[0]:<18}[{scope:<7}] {reason}")


def enabled_cwd_map(claude, plan):
    """逐个项目目录采集启用状态：{目录: {插件 id: enabled}}。"""
    result = {}
    dirs = sorted({item["project"] for item in plan if item["sortkey"] != "~user" and item["project"]})
    for directory in dirs:
        if not os.path.isdir(directory):
            continue
        rc, out = run_claude(claude, ["plugin", "list", "--json"], cwd=directory)
        if rc != 0:
            continue
        try:
            rows = json.loads(out)
        except json.JSONDecodeError:
            continue
        state = {}
        for row in rows or []:
            if isinstance(row, dict) and isinstance(row.get("id"), str):
                state[row["id"]] = bool(row.get("enabled"))
        result[directory] = state
    return result


def user_enabled_ids():
    """用户级 settings.json 里显式启用的插件 id 集合。"""
    try:
        with open(USER_SETTINGS, encoding="utf-8") as fh:
            settings = json.load(fh)
    except (OSError, json.JSONDecodeError):
        return set()
    enabled = settings.get("enabledPlugins") if isinstance(settings, dict) else None
    if not isinstance(enabled, dict):
        return set()
    return {key for key, value in enabled.items() if value is True}


def prune_disabled(claude, plan, dry, pruned, skipped):
    """清理装而未启用的安装记录（--prune-disabled 模式）。"""
    cwd_map = enabled_cwd_map(claude, plan)
    user_enabled = user_enabled_ids()
    removed = kept = prune_failed = 0
    group = ""
    for item in plan:
        plugin_id, name, scope, project = item["id"], item["name"], item["scope"], item["project"]
        if item["sortkey"] != group:
            group = item["sortkey"]
            print()
            print("user scope（全局）" if group == "~user" else project)
        alive = 0
        note = ""
        if scope == "user":
            if plugin_id in user_enabled or any(state.get(plugin_id) for state in cwd_map.values()):
                alive = 1
        else:
            state = cwd_map.get(project)
            if state is None:
                alive = 1
                note = "无法评估启用状态，跳过"
            elif state.get(plugin_id) is True:
                alive = 1
            elif plugin_id not in state:
                alive = 1
                note = "无法评估启用状态，跳过"
        if alive:
            kept += 1
            print(f"  {'NOTE':<6} {name:<18}[{scope:<7}] {note or '启用中，保留'}")
            continue
        if dry:
            print(f"  {'NOTE':<6} {name:<18}[{scope:<7}] 装而未启用（dry-run，将删除）")
            continue
        if scope == "user":
            rc, _ = run_claude(claude, ["plugin", "uninstall", plugin_id, "-s", scope, "-y", "--json"])
        else:
            rc, _ = run_claude(claude, ["plugin", "uninstall", plugin_id, "-s", scope, "-y", "--json"], cwd=project)
        if rc == 0:
            removed += 1
            print(f"  {'PASS':<6} {name:<18}[{scope:<7}] 装而未启用，已删除")
        else:
            prune_failed += 1
            print(
                f"  {'FAIL':<6} {name:<18}[{scope:<7}] 删除失败（exit {rc}）；"
                f"手动跑：cd {project or '.'} && claude plugin uninstall {plugin_id} -s {scope} -y"
            )
    report_pruned(pruned)
    report_skipped(skipped)
    print()
    print(f"合计：删除 {removed} · 保留 {kept} · 失败 {prune_failed}")


def update_plan(claude, plan, dry):
    """逐条执行更新；返回 (updated, uptodate, stale, failed)。"""
    updated = uptodate = stale = failed = 0
    group = ""
    for item in plan:
        plugin_id, name, scope, project, version = (
            item["id"],
            item["name"],
            item["scope"],
            item["project"],
            item["version"],
        )
        if item["sortkey"] != group:
            group = item["sortkey"]
            print()
            print("user scope（全局）" if group == "~user" else project)
        if dry:
            print(f"  {'PLAN':<6} {name:<18}[{scope:<7}] 当前 {version}")
            continue
        args = ["plugin", "update", plugin_id, "-y", "-s", scope, "--json"]
        rc, payload = run_claude(claude, args, cwd=None if scope == "user" else project, parse_json=True)
        if isinstance(payload, dict) and payload.get("outcome") == "ok":
            if payload.get("updateOutcome", "updated") == "up_to_date":
                uptodate += 1
                print(f"  {'NOTE':<6} {name:<18}[{scope:<7}] 已是 {payload.get('newVersion', '?')}")
            else:
                updated += 1
                print(
                    f"  {'PASS':<6} {name:<18}[{scope:<7}] "
                    f"{payload.get('oldVersion', '?')} → {payload.get('newVersion', '?')}"
                )
            continue
        failure_code = payload.get("failureCode") if isinstance(payload, dict) else None
        message = payload.get("message") if isinstance(payload, dict) else None
        if failure_code == "not_found":
            stale += 1
            cleaned = cleanup_stale(claude, plugin_id, scope, project)
            if cleaned:
                print(f"  {'PASS':<6} {name:<18}[{scope:<7}] marketplace 已无此插件，残留安装已清理")
            else:
                print(
                    f"  {'FAIL':<6} {name:<18}[{scope:<7}] marketplace 已无此插件，自动清理失败；"
                    f"手动跑：cd {project or '.'} && claude plugin uninstall {plugin_id} -s {scope}"
                )
        else:
            failed += 1
            print(f"  {'FAIL':<6} {name:<18}[{scope:<7}] 失败：{message or f'exit {rc}'}")
    return updated, uptodate, stale, failed


def cleanup_stale(claude, plugin_id, scope, project):
    """清理 marketplace 已不存在的残留安装；返回是否成功。"""
    if scope == "user":
        rc, _ = run_claude(claude, ["plugin", "uninstall", plugin_id, "-s", scope])
        return rc == 0
    if project and os.path.isdir(project):
        rc, _ = run_claude(claude, ["plugin", "uninstall", plugin_id, "-s", scope], cwd=project)
        return rc == 0
    return False


def parse_args(argv):
    """解析命令行参数。"""
    parser = argparse.ArgumentParser(
        prog="update-plugins.py",
        description="一键更新本机已安装的 nexusops 插件（user / project / local 三处 scope）",
    )
    parser.add_argument("names", nargs="*", help="只更新指定插件名")
    parser.add_argument("--marketplace", default=MARKETPLACE, help=f"marketplace 名（缺省 {MARKETPLACE}）")
    parser.add_argument(
        "--scope", action="append", choices=["user", "project", "local"], default=[], help="只更新指定 scope"
    )
    parser.add_argument("--project", action="append", default=[], help="只更新指定项目下的 project/local 安装")
    parser.add_argument("--current", action="store_true", help="只更新当前项目的 project/local + user scope")
    parser.add_argument("--dry-run", "-n", action="store_true", help="只打印更新计划，不执行")
    parser.add_argument("--no-refresh", action="store_true", help="不先刷新 marketplace")
    parser.add_argument("--prune-disabled", action="store_true", help="只清理装而未启用的安装")
    return parser.parse_args(argv)


def main(argv=None):
    """入口：刷新 marketplace → 枚举过滤 → 更新或清理。"""
    args = parse_args(argv)
    args.projects = [os.path.realpath(path) for path in args.project]
    claude = claude_bin()

    if not args.no_refresh:
        print(f"== 刷新 marketplace {args.marketplace} … ", end="", flush=True)
        rc, _ = run_claude(claude, ["plugin", "marketplace", "update", args.marketplace])
        print("完成" if rc == 0 else "失败（继续使用现有缓存）")

    instances = list_instances(claude, args.marketplace)
    pruned = []
    skipped = []
    plan = select_plan(instances, args, os.path.realpath(os.getcwd()), args.dry_run, pruned, skipped)
    if not plan and not skipped and not pruned:
        print(f"没有匹配的已安装插件（marketplace: {args.marketplace}）")
        return 0

    total = len(plan)
    if total:
        if args.prune_disabled:
            if args.dry_run:
                print(f"扫描 {total} 处安装，判定装而未启用（dry-run，不删除）：")
            else:
                print(f"扫描 {total} 处安装，清理其中装而未启用的：")
        elif args.dry_run:
            print(f"计划更新 {total} 处安装（dry-run，不执行）：")
        else:
            print(f"执行更新 {total} 处安装：")

    if args.prune_disabled:
        prune_disabled(claude, plan, args.dry_run, pruned, skipped)
        return 0

    updated, uptodate, stale, failed = update_plan(claude, plan, args.dry_run)
    report_pruned(pruned)
    report_skipped(skipped)
    if args.dry_run:
        return 0

    print()
    print(
        f"合计：更新 {updated} · 已最新 {uptodate} · 失效 {stale + len(pruned)} · 失败 {failed} · 跳过 {len(skipped)}"
    )
    if updated > 0:
        print("[WARN] 改动需重启 Claude Code 才生效")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
