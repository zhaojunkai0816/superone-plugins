#!/usr/bin/env python3
"""Flyway 迁移目录表归属摸底：表 -> 被哪些迁移文件碰过（跳过 Repeatable）。

用法: python3 table_migration_map.py [迁移目录]
      目录缺省 src/main/resources/db/migration。

出参: 每行 `表名: N 个文件 -> 文件1, 文件2`，按表名排序。速览底账——
      正则抓不全多表语句/子查询/字符串与注释里的误命中（已滤常见 SQL 关键词噪音），
      语句级归属以逐文件 Read 为准。本结果直接喂给业务域划分与终态推导。

退出码: 0 正常；2 目录不存在。
"""

import re
import sys
from pathlib import Path

PAT = re.compile(
    r"(?:create\s+table|alter\s+table|drop\s+table|truncate\s+table"
    r"|insert\s+into|update|delete\s+from|rename\s+table)\s+`?(\w+)`?",
    re.I,
)
STOPWORDS = {"current_timestamp", "set", "select", "from", "where", "now", "each", "row"}


def main() -> int:
    """扫描迁移文件提取表/列触点映射；返回进程退出码（目录缺失 2）。"""
    d = Path(sys.argv[1] if len(sys.argv) > 1 else "src/main/resources/db/migration")
    if not d.is_dir():
        print(f"目录不存在: {d}", file=sys.stderr)
        return 2
    touches: dict[str, set] = {}
    for f in sorted(d.glob("*.sql")):
        if f.name.startswith("R__"):
            continue
        text = f.read_text(encoding="utf-8", errors="replace")
        for m in PAT.finditer(text):
            table = m.group(1).lower()
            if table in STOPWORDS:
                continue
            touches.setdefault(table, set()).add(f.name)
    for t in sorted(touches):
        print(f"{t}: {len(touches[t])} 个文件 -> {', '.join(sorted(touches[t]))}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
