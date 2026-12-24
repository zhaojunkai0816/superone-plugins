# utils/assert_utils.py
"""响应断言自封装层：统一响应契约只在这里断言，用例与 Service 只消费语义方法。

分层约定：
- 本文件：通用检查器 `ResponseChecker`——`require_*` 硬断言（失败立即抛）+
  `check_*` 软断言（pytest-check 收集到用例结束汇总）。
- `services/*_service.py`：领域语义断言 `require_<domain>`（内部复用本检查器），Service 只用硬断言。
- `tests/`：只编排场景 + 调语义断言；多检查点用 `check_*`；**禁裸 `assert`**
  （纯逻辑自检须在该行或紧邻上一行注释「纯逻辑自检」）。

复制到项目后按实际替换的适配点：
- HTTP 客户端：只用 `response.status_code` / `response.json()`，requests / httpx 均可。
- 成功业务码：`SUCCESS_CODE` 默认 `0`，按项目信封调整（常见 `0` 或 `200`）。
- 信封字段：默认 `code` / `message` / `data`，按项目 ApiResult 结构调整。
- 已有断言基建包的项目：断言层做适配层 re-export 通用原语 + 信封断言，不重复实现第二套。

依赖：pytest-check（软断言族）。
"""

from __future__ import annotations

import re
from typing import Any

from pytest_check import check

SUCCESS_CODE: int = 0  # 项目成功业务码（示例 0，按项目信封调整）


class AssertionFailure(AssertionError):
    """断言失败；继承 AssertionError，pytest 直接识别为用例失败。"""


def _as_body(response: Any) -> dict[str, Any]:
    """把响应解析为 JSON 对象；非 JSON 或非对象立即失败并带原文片段。"""
    try:
        body = response.json()
    except Exception as exc:
        status = getattr(response, "status_code", "?")
        text = getattr(response, "text", "")
        raise AssertionFailure(f"响应不是 JSON：HTTP {status}，body={text[:300]!r}") from exc
    if not isinstance(body, dict):
        raise AssertionFailure(f"响应不是 JSON 对象：{body!r}")
    return body


def _resolve_path(data: Any, path: str) -> Any:
    """按点分路径取值，支持 dict/list 混合（`data.records.0.id`）。"""
    current = data
    for part in path.split("."):
        if isinstance(current, dict):
            if part not in current:
                raise AssertionFailure(f"字段不存在：{path}（缺少 {part!r}）")
            current = current[part]
        elif isinstance(current, list):
            try:
                current = current[int(part)]
            except (ValueError, IndexError) as exc:
                raise AssertionFailure(f"字段不存在：{path}（列表下标 {part!r} 越界）") from exc
        else:
            raise AssertionFailure(f"字段不存在：{path}（{part!r} 无法继续下钻）")
    return current


class ResponseChecker:
    """统一响应检查器：构造一次，链式断言。

    - `require_*`：硬断言，失败抛 `AssertionFailure` 立即 Fail-Fast（Service / 前置条件）。
    - `check_*`：软断言，失败收集到用例结束汇总（pytest-check，多检查点）。
    """

    def __init__(self, response: Any, *, success_code: int = SUCCESS_CODE) -> None:
        """保存响应与成功业务码；响应体首次访问时才解析。"""
        self.response = response
        self.success_code = success_code
        self._body: dict[str, Any] | None = None

    @property
    def body(self) -> dict[str, Any]:
        """响应体 JSON 对象（惰性解析一次）。"""
        if self._body is None:
            self._body = _as_body(self.response)
        return self._body

    # -------------------- 硬断言（require_*，Fail-Fast） --------------------

    def require_http_ok(self) -> ResponseChecker:
        """HTTP 层必须 2xx。"""
        status = self.response.status_code
        if not 200 <= status < 300:
            raise AssertionFailure(f"HTTP 状态码异常：{status}，body={self.response.text[:300]!r}")
        return self

    def require_code(self, code: int) -> ResponseChecker:
        """业务码必须精确等于 `code`。"""
        actual = self.body.get("code")
        if str(actual) != str(code):
            raise AssertionFailure(f"业务码异常：期望 {code!r}，实际 {actual!r}，body={self.body!r}")
        return self

    def require_success(self) -> ResponseChecker:
        """业务码必须等于项目成功码（`SUCCESS_CODE`，业务层判定，非 HTTP 状态码）。"""
        return self.require_code(self.success_code)

    def require_msg(self, msg: str) -> ResponseChecker:
        """提示文案必须精确等于 `msg`（仅用于无动态片段的固定文案）。"""
        actual = self.body.get("message")
        if actual != msg:
            raise AssertionFailure(f"提示文案异常：期望 {msg!r}，实际 {actual!r}，body={self.body!r}")
        return self

    def require_msg_contains(self, sub: str) -> ResponseChecker:
        """提示文案必须包含 `sub`（用于带 ID/时间的动态文案）。"""
        actual = self.body.get("message") or ""
        if sub not in actual:
            raise AssertionFailure(f"提示文案不含 {sub!r}：实际 {actual!r}，body={self.body!r}")
        return self

    def require_data(self) -> Any:
        """返回业务载荷；载荷为 None 或缺失时失败。"""
        if "data" not in self.body or self.body["data"] is None:
            raise AssertionFailure(f"响应缺少业务载荷 data：{self.body!r}")
        return self.body["data"]

    def require_field(self, path: str, expected: Any) -> ResponseChecker:
        """点分路径字段必须精确等于 `expected`。"""
        actual = _resolve_path(self.body, path)
        if actual != expected:
            raise AssertionFailure(f"字段 {path} 异常：期望 {expected!r}，实际 {actual!r}")
        return self

    def require_field_exists(self, path: str) -> ResponseChecker:
        """点分路径字段必须存在（允许值为 None）。"""
        _resolve_path(self.body, path)
        return self

    def require_list_length(self, path: str, expected: int) -> ResponseChecker:
        """点分路径列表长度必须等于 `expected`。"""
        actual = _resolve_path(self.body, path)
        if not isinstance(actual, list):
            raise AssertionFailure(f"字段 {path} 不是列表：{actual!r}")
        if len(actual) != expected:
            raise AssertionFailure(f"字段 {path} 长度异常：期望 {expected}，实际 {len(actual)}")
        return self

    # -------------------- 软断言（check_*，收集式） --------------------

    def check_success(self) -> ResponseChecker:
        """软断言：业务码等于项目成功码。"""
        with check:
            actual = self.body.get("code")
            assert str(actual) == str(self.success_code), (
                f"业务码异常：期望 {self.success_code!r}，实际 {actual!r}，body={self.body!r}"
            )
        return self

    def check_code(self, code: int) -> ResponseChecker:
        """软断言：业务码精确等于 `code`。"""
        with check:
            actual = self.body.get("code")
            assert str(actual) == str(code), f"业务码异常：期望 {code!r}，实际 {actual!r}，body={self.body!r}"
        return self

    def check_failed(self, expected_code: int | None = None) -> ResponseChecker:
        """软断言：业务失败（负向用例首选）；给定 `expected_code` 时精确断言该失败码。"""
        with check:
            actual = self.body.get("code")
            if expected_code is not None:
                assert str(actual) == str(expected_code), (
                    f"失败码异常：期望 {expected_code!r}，实际 {actual!r}，body={self.body!r}"
                )
            else:
                assert str(actual) != str(self.success_code), (
                    f"期望业务失败但返回成功：code={actual!r}，body={self.body!r}"
                )
        return self

    def check_msg_contains(self, sub: str) -> ResponseChecker:
        """软断言：提示文案包含 `sub`（动态文案禁止精确等）。"""
        with check:
            actual = self.body.get("message") or ""
            assert sub in actual, f"提示文案不含 {sub!r}：实际 {actual!r}，body={self.body!r}"
        return self

    def check_msg_matches(self, pattern: str) -> ResponseChecker:
        """软断言：提示文案匹配正则 `pattern`。"""
        with check:
            actual = self.body.get("message") or ""
            assert re.search(pattern, actual), f"提示文案不匹配 {pattern!r}：实际 {actual!r}，body={self.body!r}"
        return self

    def check_field_equals(self, path: str, expected: Any) -> ResponseChecker:
        """软断言：点分路径字段精确等于 `expected`。"""
        with check:
            try:
                actual = _resolve_path(self.body, path)
            except AssertionFailure as exc:
                raise AssertionError(f"字段 {path} 断言失败：{exc}") from exc
            else:
                assert actual == expected, f"字段 {path} 异常：期望 {expected!r}，实际 {actual!r}"
        return self

    def check_field_exists(self, path: str) -> ResponseChecker:
        """软断言：点分路径字段存在（允许值为 None）。"""
        with check:
            try:
                _resolve_path(self.body, path)
            except AssertionFailure as exc:
                raise AssertionError(f"字段 {path} 断言失败：{exc}") from exc
        return self

    def check_list_length(self, path: str, expected: int) -> ResponseChecker:
        """软断言：点分路径列表长度等于 `expected`。"""
        with check:
            try:
                actual = _resolve_path(self.body, path)
            except AssertionFailure as exc:
                raise AssertionError(f"字段 {path} 断言失败：{exc}") from exc
            else:
                assert isinstance(actual, list), f"字段 {path} 不是列表：{actual!r}"
                assert len(actual) == expected, f"字段 {path} 长度异常：期望 {expected}，实际 {len(actual)}"
        return self


# -------------------- 模块级便捷封装 --------------------


def require_success(response: Any, *, success_code: int = SUCCESS_CODE) -> dict[str, Any]:
    """模块级硬断言：业务成功（Service 层前置条件首选），返回响应体便于继续断言。"""
    return ResponseChecker(response, success_code=success_code).require_success().body


def require_http_ok(response: Any) -> ResponseChecker:
    """模块级硬断言：仅校验 HTTP 2xx，返回检查器。"""
    return ResponseChecker(response).require_http_ok()


def check_failed(
    response: Any, expected_code: int | None = None, *, success_code: int = SUCCESS_CODE
) -> ResponseChecker:
    """模块级软断言：业务失败（负向用例首选）。"""
    return ResponseChecker(response, success_code=success_code).check_failed(expected_code)


def check_msg_contains(response: Any, substring: str) -> ResponseChecker:
    """模块级软断言：提示文案包含子串。"""
    return ResponseChecker(response).check_msg_contains(substring)


def check_msg_matches(response: Any, pattern: str) -> ResponseChecker:
    """模块级软断言：提示文案匹配正则。"""
    return ResponseChecker(response).check_msg_matches(pattern)


def check_field_equals(response: Any, path: str, expected: Any) -> ResponseChecker:
    """模块级软断言：点分路径字段等于期望值。"""
    return ResponseChecker(response).check_field_equals(path, expected)
