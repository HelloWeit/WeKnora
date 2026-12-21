#!/usr/bin/env python3
"""政务演示 MCP 的工具契约测试（需先启动 server.py）。

核心断言：工具返回的 weknora.gov-demo/v1 JSON 必须出现在 MCP 响应的
`content` 数组里、且是 `type == "text"` 的 item —— 这是 WeKnora
`internal/mcp/client.go` 唯一会读取的字段（design.md D2）。
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import sys
from typing import Any

import httpx
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

EXPECTED_TOOLS = {
    "match_government_matter",
    "submit_demo_application",
    "check_application_materials",
}
PROTOCOL_SCHEMA = "weknora.gov-demo/v1"
CARD_KEYS = ("id", "type", "title", "status", "fields", "actions")
RECEIPT_RE = re.compile(r"DEMO-GJJ-\d{8}-\d{3}")
MATERIAL_CHECKLIST = ("本人身份证件", "房屋租赁合同", "租金缴纳证明", "无房证明")

_results: list[tuple[bool, str]] = []


def check(passed: bool, label: str) -> bool:
    _results.append((bool(passed), label))
    print(f"  [{'PASS' if passed else 'FAIL'}] {label}")
    return bool(passed)


def text_payload(result: Any, label: str) -> dict[str, Any] | None:
    """从 MCP 响应中取出 type=text 的 content item 并反序列化。"""
    raw = result.model_dump(mode="json")
    items = [c for c in raw.get("content", []) if c.get("type") == "text"]
    if not check(bool(items), f"{label}: content 数组存在 type=text 的 item"):
        return None
    try:
        payload = json.loads(items[0]["text"])
    except json.JSONDecodeError as exc:
        check(False, f"{label}: text 是合法 JSON（{exc}）")
        return None
    check(True, f"{label}: text 是合法 JSON")
    return payload


def check_protocol(payload: dict[str, Any], label: str) -> None:
    check(payload.get("schema") == PROTOCOL_SCHEMA, f"{label}: schema = {PROTOCOL_SCHEMA}")
    check(payload.get("demo") is True, f"{label}: demo = true")
    check(bool(payload.get("summary")), f"{label}: summary 非空")
    card = payload.get("card") or {}
    missing = [k for k in CARD_KEYS if k not in card]
    check(not missing, f"{label}: card.{'/'.join(CARD_KEYS)} 齐全" + (f"，缺 {missing}" if missing else ""))


async def run(base: str, token: str) -> None:
    async with httpx.AsyncClient(
        headers={"Authorization": f"Bearer {token}"},
        timeout=30.0,
    ) as http_client:
        async with streamable_http_client(base, http_client=http_client) as (read, write):
            async with ClientSession(read, write) as session:
                await session.initialize()

                print(f"connected: {base}\n")

                print("1) 工具清单")
                tools = await session.list_tools()
                names = {t.name for t in tools.tools}
                for tool in tools.tools:
                    print(f"      - {tool.name}")
                check(names == EXPECTED_TOOLS, f"仅暴露 {sorted(EXPECTED_TOOLS)}，实际 {sorted(names)}")

                print("\n2) match_government_matter（命中）")
                hit = text_payload(
                    await session.call_tool(
                        "match_government_matter",
                        {"query": "我在西安租房，想把公积金取出来。"},
                    ),
                    "hit",
                )
                if hit:
                    check_protocol(hit, "hit")
                    check(hit["card"]["type"] == "matter_confirmation", "hit: card.type = matter_confirmation")
                    check(hit["card"]["status"] == "matched", "hit: card.status = matched")
                    check(hit.get("matter_code") == "GJJ_RENT_WITHDRAWAL", "hit: matter_code = GJJ_RENT_WITHDRAWAL")
                    check(hit.get("matter_name") == "住房公积金租房提取", "hit: matter_name = 住房公积金租房提取")
                    check(hit.get("region") == "西安市", "hit: region = 西安市")
                    check(hit.get("confidence") == "高", "hit: confidence = 高")
                    check(bool(hit.get("next_step")), "hit: next_step 非空")

                print("\n3) match_government_matter（未命中）")
                miss = text_payload(
                    await session.call_tool(
                        "match_government_matter", {"query": "今天上海天气怎么样？"}
                    ),
                    "miss",
                )
                if miss:
                    check_protocol(miss, "miss")
                    check(miss["card"]["status"] != "matched", f"miss: card.status != matched（{miss['card']['status']}）")
                    check("未匹配到" in miss["summary"], "miss: summary 说明未匹配到演示事项")

                print("\n4) submit_demo_application")
                sub = text_payload(
                    await session.call_tool(
                        "submit_demo_application",
                        {"region": "西安市", "remark": "演示备注"},
                    ),
                    "submit",
                )
                if sub:
                    check_protocol(sub, "submit")
                    check(sub["card"]["type"] == "application_status", "submit: card.type = application_status")
                    check(sub.get("status") == "accepted", "submit: status = accepted")
                    check(sub["card"]["status"] == "accepted", "submit: card.status = accepted")
                    receipt = sub.get("receipt_no", "")
                    check(bool(RECEIPT_RE.fullmatch(receipt)), f"submit: receipt_no 匹配 DEMO-GJJ-\\d{{8}}-\\d{{3}}（{receipt}）")
                    app_id = sub.get("application_id", "")
                    check(app_id.startswith("DEMO"), f"submit: application_id 以 DEMO 开头（{app_id}）")
                    check("仅为模拟演示" in sub["summary"], "submit: summary 含模拟演示声明")

                print("\n5) check_application_materials（完整材料包）")
                complete = text_payload(
                    await session.call_tool(
                        "check_application_materials",
                        {"matter_code": "GJJ_RENT_WITHDRAWAL", "material_package": "complete"},
                    ),
                    "materials-complete",
                )
                if complete:
                    check_protocol(complete, "materials-complete")
                    materials = complete.get("materials") or []
                    statuses = {m["name"]: m["status"] for m in materials}
                    check(
                        statuses == {name: "passed" for name in MATERIAL_CHECKLIST},
                        f"materials-complete: 四项材料均为 passed（实际 {statuses}）",
                    )
                    check(
                        complete.get("overall_status") == "passed",
                        f"materials-complete: overall_status = passed（实际 {complete.get('overall_status')}）",
                    )
                    check(
                        complete["card"]["type"] == "material_check",
                        "materials-complete: card.type = material_check",
                    )
                    check(
                        complete["card"]["status"] == "passed",
                        "materials-complete: card.status = passed",
                    )
                    action_kinds = {a.get("kind") for a in complete["card"]["actions"]}
                    check(
                        "submit_review" in action_kinds,
                        f"materials-complete: card.actions 含 submit_review（实际 {action_kinds}）",
                    )

                print("\n6) check_application_materials（异常材料包）")
                incomplete = text_payload(
                    await session.call_tool(
                        "check_application_materials",
                        {"matter_code": "GJJ_RENT_WITHDRAWAL", "material_package": "incomplete"},
                    ),
                    "materials-incomplete",
                )
                if incomplete:
                    check_protocol(incomplete, "materials-incomplete")
                    materials = incomplete.get("materials") or []
                    by_name = {m["name"]: m for m in materials}
                    check(
                        by_name.get("本人身份证件", {}).get("status") == "passed",
                        "materials-incomplete: 本人身份证件 = passed",
                    )
                    check(
                        by_name.get("房屋租赁合同", {}).get("status") == "passed",
                        "materials-incomplete: 房屋租赁合同 = passed",
                    )
                    check(
                        by_name.get("租金缴纳证明", {}).get("status") == "missing",
                        "materials-incomplete: 租金缴纳证明 = missing",
                    )
                    wufang = by_name.get("无房证明", {})
                    check(
                        wufang.get("status") == "failed",
                        "materials-incomplete: 无房证明 = failed",
                    )
                    check(
                        wufang.get("reason") == "申请人信息与申报信息不一致",
                        f"materials-incomplete: 无房证明 reason 正确（实际 {wufang.get('reason')}）",
                    )
                    check(
                        incomplete.get("overall_status") == "needs_supplement",
                        f"materials-incomplete: overall_status = needs_supplement（实际 {incomplete.get('overall_status')}）",
                    )
                    check(
                        incomplete["card"]["status"] == "needs_supplement",
                        "materials-incomplete: card.status = needs_supplement",
                    )
                    actions = incomplete["card"]["actions"]
                    action_kinds = {a.get("kind") for a in actions}
                    check(
                        action_kinds == {"resubmit_complete"},
                        f"materials-incomplete: card.actions 只含 resubmit_complete（实际 {action_kinds}）",
                    )
                    check(
                        len(actions) == 1 and actions[0].get("id") == "resubmit_complete",
                        f"materials-incomplete: card.actions 仅一项且 id = resubmit_complete（实际 {actions}）",
                    )
                    raw = json.dumps(incomplete, ensure_ascii=False)
                    check(
                        "application_id" not in raw and "receipt_no" not in raw,
                        "materials-incomplete: 不含 application_id / receipt_no",
                    )

                print("\n7) check_application_materials（未知 material_package）")
                unknown_pkg = text_payload(
                    await session.call_tool(
                        "check_application_materials",
                        {"matter_code": "GJJ_RENT_WITHDRAWAL", "material_package": "bogus"},
                    ),
                    "materials-unknown-package",
                )
                if unknown_pkg:
                    check_protocol(unknown_pkg, "materials-unknown-package")
                    status = unknown_pkg.get("overall_status")
                    check(
                        status not in ("passed", "needs_supplement"),
                        f"materials-unknown-package: overall_status 不为 passed/needs_supplement（实际 {status}）",
                    )
                    check(
                        "complete" in unknown_pkg["summary"] and "incomplete" in unknown_pkg["summary"],
                        "materials-unknown-package: summary 说明仅支持 complete/incomplete",
                    )

                print("\n8) check_application_materials（非法 matter_code）")
                unknown_matter = text_payload(
                    await session.call_tool(
                        "check_application_materials",
                        {"matter_code": "SOME_OTHER_MATTER", "material_package": "complete"},
                    ),
                    "materials-unknown-matter",
                )
                if unknown_matter:
                    check_protocol(unknown_matter, "materials-unknown-matter")
                    status = unknown_matter.get("overall_status")
                    check(
                        status not in ("passed", "needs_supplement"),
                        f"materials-unknown-matter: overall_status 不为 passed/needs_supplement（实际 {status}）",
                    )
                    check(
                        "暂未开放" in unknown_matter["summary"] or "不支持" in unknown_matter["summary"],
                        "materials-unknown-matter: summary 说明当前演示暂未开放该事项材料核验",
                    )


async def main() -> int:
    base = os.getenv("GOV_MCP_URL", "http://127.0.0.1:8011/mcp")
    token = os.getenv("MCP_SERVER_AUTH_TOKEN", "weknora-gov-demo-token")

    await run(base, token)

    failed = [label for ok, label in _results if not ok]
    print("\n" + "-" * 60)
    print(f"总计 {len(_results)} 项断言，通过 {len(_results) - len(failed)}，失败 {len(failed)}")
    if failed:
        for label in failed:
            print(f"  FAILED: {label}")
        print("结果: FAIL")
        return 1
    print("结果: PASS")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(asyncio.run(main()))
    except SystemExit:
        raise
    except Exception as exc:  # noqa: BLE001
        print(f"failed: {exc}", file=sys.stderr)
        print("先启动服务: ./start.sh", file=sys.stderr)
        raise SystemExit(1) from exc
