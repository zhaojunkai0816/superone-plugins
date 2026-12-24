"""AC 样例变异门 runner 模板（复制到 tests/mutation/runner/test_ac_mutation.py）。

契约（详见 autotest:test-design 的 references/ac-example-mutation.md）：
- `AC_EXAMPLES_FILE` 指向当前变异后的 examples JSON。
- `AC_MUTATION_CASE_ID` / `AC_MUTATION_CASE_INDEX` 指定当前变异所在 case；只跑该 case。
- exit 0 = 测试通过（survived），exit 1 = 断言失败（killed），其他 = 基础设施错误。
- 环境不可用、样例缺失、runner 未实现或破坏令牌未实现时，用 `pytest.exit(..., returncode=2)`
  失败退出，不 `skip`、不静默通过。
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

import pytest

EXAMPLES_ENV = "AC_EXAMPLES_FILE"
CASE_ID_ENV = "AC_MUTATION_CASE_ID"
CASE_INDEX_ENV = "AC_MUTATION_CASE_INDEX"


def _load_cases() -> list[dict[str, Any]]:
    """读取当前变异后的 examples JSON。

    Returns:
        样例 case 列表。
    """
    path = os.environ.get(EXAMPLES_ENV)
    if not path:
        pytest.exit(f"缺少环境变量 {EXAMPLES_ENV}", returncode=2)
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        pytest.exit(f"读取样例失败：{path}（{exc}）", returncode=2)
    cases = data.get("cases")
    if not isinstance(cases, list) or not cases:
        pytest.exit(f"样例文件没有 cases：{path}", returncode=2)
    return [case for case in cases if isinstance(case, dict)]


def _select_cases(cases: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """按变异执行器注入的 case 标识/下标筛选当前 case。

    Args:
        cases: 全部样例 case。

    Returns:
        只包含当前变异 case 的列表；未注入标识时返回全部。
    """
    case_id = os.environ.get(CASE_ID_ENV)
    if case_id:
        selected = [case for case in cases if case.get("id") == case_id]
        if not selected:
            pytest.exit(f"找不到 {CASE_ID_ENV}={case_id} 对应的 case", returncode=2)
        return selected

    index_raw = os.environ.get(CASE_INDEX_ENV)
    if index_raw is not None:
        try:
            index = int(index_raw)
            return [cases[index]]
        except (ValueError, IndexError):
            pytest.exit(f"非法 {CASE_INDEX_ENV}={index_raw}", returncode=2)

    return cases


def _apply_closure_break(values: dict[str, Any]) -> None:
    """施加结果变异破坏；令牌由项目自行实现。

    破坏令牌示例：code_corrupted / file_truncated / db_stale / db_missing /
    ack_rejected / readback_stale。基线固定 `none`。

    Args:
        values: 当前 case 的样例值。
    """
    token = str(values.get("closure_break", "none"))
    if token == "none":
        return
    # TODO: 按 token 破坏码内容 / 截断文件 / 写后改库 / 拒绝回执 / 读回旧值。
    pytest.exit(f"runner 未实现 closure_break={token}：补上破坏逻辑再跑", returncode=2)


def run_case(case: dict[str, Any], values: dict[str, Any]) -> None:
    """执行一条 AC 样例并按期望值断言；复制后按项目实际替换。

    Args:
        case: 样例 case（含 id / ac / layer / mutation / anchor）。
        values: 样例值（全部为字符串，数字/布尔也写成字符串）。

    Raises:
        AssertionError: 实际结果与期望值不一致（变异门据此判 killed）。
    """
    # TODO: 按 layer 调项目 Service / UI Page Object，使用 values 驱动；
    # 断言 values 里的 expected_* / 结果锚点字段。示例：
    #
    #   result = order_service.create_order(amount=values["amount"])
    #   assert result.status == values["status"]
    #   assert result.total == values["expected_total"]
    #
    # 未实现时失败退出，避免所有变异被误判为 killed。
    pytest.exit("runner 未实现：按项目业务补 run_case 后再跑", returncode=2)


CASES = _select_cases(_load_cases())


@pytest.mark.parametrize(
    "case",
    CASES,
    ids=[str(case.get("id", f"case-{index}")) for index, case in enumerate(CASES)],
)
def test_ac_example(case: dict[str, Any]) -> None:
    """逐条执行当前变异 case。

    Args:
        case: 当前样例 case。
    """
    values = case.get("values")
    if not isinstance(values, dict):
        pytest.exit(f"case 缺少 values：{case.get('id')}", returncode=2)
    _apply_closure_break(values)
    run_case(case, values)
