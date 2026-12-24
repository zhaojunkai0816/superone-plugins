#!/usr/bin/env python3
"""checkstyle 两件套漂移比对（只读）：仓根配置文件 vs 插件正典。

用法: python3 checkstyle_drift.py [--repo-root DIR] [--canonical-dir DIR]
      --repo-root      仓库根目录，缺省当前目录；比对 checkstyle-comments.xml 与
                       checkstyle-suppressions.xml 两个固定文件。
      --canonical-dir  正典目录，缺省按本脚本安装位置解析为
                       <skill>/assets（本 skill 自带的 checkstyle 两件套）。

出参: 每个文件一行判定：
      EQUAL                       内容一致（归一化 BOM 与行尾后逐行相等）
      DRIFT (+差异行数, 前 10 行)  内容漂移
      MISSING(仓根)               仓根缺该文件
      MISSING(正典)               正典目录缺该文件
      末尾汇总行 == drift N / missing M ==

退出码: 0 全部 EQUAL；1 存在漂移或缺件；2 路径错误（仓根/正典目录不存在）。
"""

import argparse
import difflib
import sys
from pathlib import Path

FILES = ("checkstyle-comments.xml", "checkstyle-suppressions.xml")
DEFAULT_CANONICAL = Path(__file__).resolve().parents[1] / "assets"


def normalize(path: Path) -> list[str]:
    """读取文本并归一化（去 BOM、统一 LF），返回行列表。"""
    text = path.read_bytes().decode("utf-8-sig", errors="replace")
    return text.replace("\r\n", "\n").replace("\r", "\n").split("\n")


def main() -> int:
    """比对两件套并打印判定；返回退出码（有漂移 1、路径错误 2）。"""
    ap = argparse.ArgumentParser(add_help=True, description="checkstyle 两件套漂移比对（只读）")
    ap.add_argument("--repo-root", default=".", help="仓库根目录（缺省 .）")
    ap.add_argument("--canonical-dir", default=str(DEFAULT_CANONICAL), help="正典目录")
    args = ap.parse_args()

    repo = Path(args.repo_root)
    canonical = Path(args.canonical_dir)
    for label, p in (("仓库根", repo), ("正典目录", canonical)):
        if not p.is_dir():
            print(f"{label}不存在: {p}", file=sys.stderr)
            return 2

    drift = missing = 0
    for name in FILES:
        local, canon = repo / name, canonical / name
        if not canon.is_file():
            print(f"{name}: MISSING(正典) {canon}")
            missing += 1
            continue
        if not local.is_file():
            print(f"{name}: MISSING(仓根) {local}")
            missing += 1
            continue
        a, b = normalize(canon), normalize(local)
        if a == b:
            print(f"{name}: EQUAL")
            continue
        diff = list(difflib.unified_diff(a, b, fromfile=f"正典/{name}", tofile=f"仓根/{name}", n=0, lineterm=""))
        changed = sum(1 for line in diff if line[:1] in "+-" and not line.startswith(("+++", "---")))
        print(f"{name}: DRIFT 差异 {changed} 行")
        for line in diff[:10]:
            print(f"  {line}")
        drift += 1

    print(f"== drift {drift} / missing {missing} ==")
    return 1 if drift or missing else 0


if __name__ == "__main__":
    sys.exit(main())
