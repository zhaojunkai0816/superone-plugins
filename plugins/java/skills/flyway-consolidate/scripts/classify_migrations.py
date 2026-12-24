#!/usr/bin/env python3
"""Flyway 迁移目录四类文件判别：版本化 / Repeatable / callback / 散落，含版本冲突检测。

用法: python3 classify_migrations.py [迁移目录]
      目录缺省 src/main/resources/db/migration（Liquibase changelog 目录亦可传入）。

出参: 四段清单（版本化按版本数值排序，非字典序）+ 冲突行以 !! 前缀打印：
      == 版本化 N 个 ==      （V*/纯数字前缀，整合对象）
      == Repeatable N 个 ==  （R__，不合并原样保留）
      == callback N 个 ==    （afterMigrate*.sql 等，原位保留）
      == 散落 N 个 ==        （无版本前缀/临时命名，问用户处置）
      !! 版本冲突: a.sql 与 b.sql   （含零填充 V001__ 与 V1__ 视为同版本）

退出码: 0 正常；2 目录不存在或存在版本冲突（冲突需人工裁决后再整合）。
"""

import re
import sys
from pathlib import Path

CB = re.compile(r"^(before|after)(Migrate|MigrateApplied|Undo|UndoApplied|Clean|Baseline)(_\w+)?\.sql$")
VER = re.compile(r"^(?:V)?(\d+(?:\.\d+)*)__(.+)\.sql$")


def main() -> int:
    """按版本化 / Repeatable / callback / 散落分类迁移文件并输出；返回进程退出码（目录缺失 2）。"""
    d = Path(sys.argv[1] if len(sys.argv) > 1 else "src/main/resources/db/migration")
    if not d.is_dir():
        print(f"目录不存在: {d}", file=sys.stderr)
        return 2
    versioned, repeatable, callback, stray = [], [], [], []
    for f in sorted(d.glob("*.sql")):
        n = f.name
        if n.startswith("R__"):
            repeatable.append(n)
        elif CB.match(n):
            callback.append(n)
        else:
            m = VER.match(n)
            if m:
                versioned.append((tuple(int(x) for x in m.group(1).split(".")), n))
            else:
                stray.append(n)
    versioned.sort()
    conflict = False
    seen: dict[tuple, str] = {}
    for v, n in versioned:
        if v in seen:
            print(f"!! 版本冲突: {n} 与 {seen[v]}")
            conflict = True
        seen[v] = n
    print(f"== 版本化 {len(versioned)} 个 ==")
    for _, n in versioned:
        print(n)
    for label, items in (("Repeatable", repeatable), ("callback", callback), ("散落", stray)):
        print(f"== {label} {len(items)} 个 ==")
        for n in items:
            print(n)
    return 2 if conflict else 0


if __name__ == "__main__":
    sys.exit(main())
