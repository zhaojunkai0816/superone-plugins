#!/usr/bin/env python3
"""更新本机 nexusops CLI 包到私有源最新版，并卸载清单外旧包。

用法：python3 update-plugins-cli.py [--check]
退出码：0 全部就绪；1 有安装/卸载/查询失败。
"""

import re
import shutil
import subprocess
import sys

# 现行 CLI 清单（团队发布的用户面包；core/engine/config/build 是内部依赖，npm 自带，不在全局装）。
# 新包进列车时在此登记；被取代的旧包从清单移除后由下方清扫自动卸载。
PKGS = [
    "@nexusops/dashboard",
    "@nexusops/plugins-cli",
    "@nexusops/plugins-host",
    "@nexusops/plugins-insight",
    "@nexusops/plugins-knowledge",
    "@nexusops/plugins-observability",
    "@nexusops/plugins-autotest",
    "@nexusops/plugins-autotest-loop",
]

PACKAGE_LINE = re.compile(r"^package ([^ ]+)@")


def usage():
    """打印脚本说明。"""
    print(__doc__.strip())


def last_line(text):
    """取多行输出最后一行（去除尾部空白）。"""
    lines = [line for line in text.splitlines() if line.strip()]
    return lines[-1].strip() if lines else ""


def run(cmd, capture=False):
    """执行命令，返回 (退出码, stdout+stderr)。"""
    try:
        proc = subprocess.run(
            cmd,
            capture_output=capture,
            text=True,
            check=False,
        )
    except OSError as exc:
        return 1, str(exc)
    out = ""
    if capture:
        out = (proc.stdout or "") + (proc.stderr or "")
    return proc.returncode, out


def installed_lines():
    """读取 Volta 安装明细：逐行 `package <name>@<version> ...`。"""
    rc, out = run(["volta", "list", "--format", "plain"], capture=True)
    if rc != 0:
        return []
    return [line for line in out.splitlines() if line.startswith("package ")]


def installed_version(lines, pkg):
    """取已装版本；未装返回空串。"""
    prefix = f"package {pkg}@"
    for line in lines:
        if line.startswith(prefix):
            rest = line[len(prefix) :]
            return rest.split()[0] if rest.split() else ""
    return ""


def install_package(pkg, latest):
    """安装/升级全局包，返回 (成功, 输出尾行)。"""
    rc, out = run(["npm", "install", "-g", f"{pkg}@latest"], capture=True)
    return rc == 0, last_line(out)


def main(argv=None):
    """入口：先更新清单内包，再清扫清单外遗留包。"""
    args = list(sys.argv[1:] if argv is None else argv)
    check_only = False
    if args:
        if args[0] == "--check" and len(args) == 1:
            check_only = True
        elif args[0] in ("-h", "--help") and len(args) == 1:
            usage()
            return 0
        else:
            print(f"未知参数：{args[0]}（用法见 -h）", file=sys.stderr)
            return 1

    if shutil.which("npm") is None:
        print("npm 不可用——随 Node.js 安装", file=sys.stderr)
        return 1
    if shutil.which("volta") is None:
        print("volta 不可用——全局包宿主缺失，先装 volta（https://volta.sh）", file=sys.stderr)
        return 1

    lines = installed_lines()
    updated = fresh = uptodate = swept = failed = 0

    print(f"== 更新（清单 {len(PKGS)} 包）==")
    for pkg in PKGS:
        rc, out = run(["npm", "view", pkg, "version"], capture=True)
        latest = out.strip()
        if rc != 0 or not latest:
            print(f"{pkg}  查询失败（registry 不可达或包不存在）")
            failed += 1
            continue
        cur = installed_version(lines, pkg)
        if not cur:
            if check_only:
                print(f"{pkg}  未安装 → 将新装 {latest}")
            else:
                print(f"{pkg}  新装 {latest}  安装中…")
                ok, tail = install_package(pkg, latest)
                if ok:
                    print(f"{pkg}  新装 {latest}  完成")
                    fresh += 1
                else:
                    print(f"{pkg}  新装失败：{tail}")
                    failed += 1
        elif cur == latest:
            print(f"{pkg}  {cur}  已最新")
            uptodate += 1
        elif check_only:
            print(f"{pkg}  {cur} → 将升到 {latest}")
        else:
            print(f"{pkg}  {cur} → {latest}  安装中…")
            ok, tail = install_package(pkg, latest)
            if ok:
                print(f"{pkg}  {cur} → {latest}  已更新")
                updated += 1
            else:
                print(f"{pkg}  {cur} → {latest} 更新失败：{tail}")
                failed += 1

    print("== 清扫（清单外的 nexusops 全局包）==")
    names = sorted({m.group(1) for line in lines if (m := PACKAGE_LINE.match(line))})
    sweepable = [
        name for name in names if (name.startswith("@nexusops/") or name.startswith("nexusops-")) and name not in PKGS
    ]
    if not sweepable:
        print("无过时包")
    else:
        for name in sweepable:
            ver = installed_version(lines, name)
            if check_only:
                print(f"{name}@{ver}  将卸载（不在现行清单）")
                continue
            print(f"{name}@{ver}  卸载中…")
            rc, out = run(["volta", "uninstall", name], capture=True)
            if rc == 0:
                print(f"{name}@{ver}  已卸载（不在现行清单）")
                swept += 1
            else:
                print(f"{name}@{ver}  卸载失败：{last_line(out)}")
                failed += 1

    if check_only:
        print("== dry-run：未改动任何包 ==")
        return 0

    print(f"== 汇总：更新 {updated} / 新装 {fresh} / 已最新 {uptodate} / 清扫 {swept} / 失败 {failed} ==")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
