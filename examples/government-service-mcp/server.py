#!/usr/bin/env python3
"""
WeKnora 模拟政务 MCP Server（技术探针 / DEMO）

验证「返回版本化结构化 JSON 的外部 MCP 工具结果」能否走完 WeKnora 现有
Agent → SSE → 审批 → agent_steps 持久化 → 刷新恢复 的完整链路。
全部数据均为模拟演示数据，不接入任何真实政务系统。

默认以 Streamable HTTP 监听 http://127.0.0.1:8011/mcp

启动：
  export MCP_SERVER_AUTH_TOKEN=weknora-gov-demo-token
  python server.py

WeKnora 配置：
  传输：HTTP Streamable
  URL：http://127.0.0.1:8011/mcp
  认证：Bearer，令牌与 MCP_SERVER_AUTH_TOKEN 一致
"""

from __future__ import annotations

import argparse
import asyncio
import logging
import os
import secrets
import sys
import threading
import uuid
from datetime import datetime
from typing import Any

from mcp.server import MCPServer

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
logger = logging.getLogger("government-service-mcp")

mcp = MCPServer("weknora-government-service-mcp", version="0.1.0")

PROTOCOL_SCHEMA = "weknora.gov-demo/v1"

DEMO_NOTICE = "仅为模拟演示，未向真实政务系统提交。"

# 唯一的演示事项假数据，不含任何真实姓名/证件号/手机号等可识别个人信息。
DEMO_MATTER: dict[str, str] = {
    "code": "GJJ_RENT_WITHDRAWAL",
    "name": "住房公积金租房提取",
    "region": "西安市",
    "confidence": "高",
    "next_step": "确认办理或补充无房情况",
}

REGION_KEYWORDS = ("西安", "xi'an", "xian")
HOUSING_FUND_KEYWORDS = ("公积金", "住房基金", "housing fund", "gjj")
RENT_KEYWORDS = ("租房", "租住", "房租", "租赁")
WITHDRAW_KEYWORDS = ("提取", "取出", "提现", "支取", "取钱")

_receipt_lock = threading.Lock()
_receipt_seq = 0

# 固定材料清单，顺序固定，均为演示占位材料名，不含任何真实证件号或个人信息。
MATERIAL_CHECKLIST: tuple[str, ...] = (
    "本人身份证件",
    "房屋租赁合同",
    "租金缴纳证明",
    "无房证明",
)

INCOMPLETE_MATERIAL_REASON = "申请人信息与申报信息不一致"

_MATERIAL_STATUS_LABEL = {"passed": "通过", "missing": "缺失", "failed": "不通过"}


def network_transport_auth_token() -> str:
    return os.getenv("MCP_SERVER_AUTH_TOKEN", "").strip()


def require_network_transport_auth(transport: str) -> str:
    token = network_transport_auth_token()
    if transport in ("sse", "http") and not token:
        logger.error(
            "MCP_SERVER_AUTH_TOKEN is required for %s transport. "
            "Example: export MCP_SERVER_AUTH_TOKEN=weknora-gov-demo-token",
            transport,
        )
        sys.exit(1)
    return token


class MCPAuthMiddleware:
    """SSE / HTTP 传输的 Bearer 鉴权中间件。"""

    def __init__(self, app, token: str):
        self.app = app
        self.token = token

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return

        headers = {
            k.decode("latin-1").lower(): v.decode("latin-1")
            for k, v in scope.get("headers", [])
        }
        provided = ""
        auth = headers.get("authorization", "")
        if auth.lower().startswith("bearer "):
            provided = auth[7:].strip()
        elif "x-mcp-auth-token" in headers:
            provided = headers["x-mcp-auth-token"]

        if not provided or not secrets.compare_digest(provided, self.token):
            body = b'{"error":"unauthorized"}'
            await send(
                {
                    "type": "http.response.start",
                    "status": 401,
                    "headers": [[b"content-type", b"application/json"]],
                }
            )
            await send({"type": "http.response.body", "body": body})
            return

        await self.app(scope, receive, send)


def build_payload(
    *,
    summary: str,
    card_id: str,
    card_type: str,
    card_title: str,
    card_status: str,
    fields: list[dict[str, str]],
    actions: list[dict[str, str]],
    **extra: Any,
) -> dict[str, Any]:
    """构造 weknora.gov-demo/v1 结构化结果。"""
    payload: dict[str, Any] = {
        "schema": PROTOCOL_SCHEMA,
        "demo": True,
        "summary": summary,
    }
    payload.update(extra)
    payload["card"] = {
        "id": card_id,
        "type": card_type,
        "title": card_title,
        "status": card_status,
        "fields": fields,
        "actions": actions,
    }
    return payload


def next_receipt_no() -> str:
    """进程内自增受理编号，重启归零，不做持久化。"""
    global _receipt_seq
    with _receipt_lock:
        _receipt_seq += 1
        seq = _receipt_seq
    return f"DEMO-GJJ-{datetime.now().strftime('%Y%m%d')}-{seq:03d}"


def _hits(text: str, keywords: tuple[str, ...]) -> bool:
    return any(kw in text for kw in keywords)


@mcp.tool()
def match_government_matter(query: str, region: str = "") -> dict[str, Any]:
    """根据用户的自然语言描述匹配政务事项（模拟演示数据）。

    query 为用户原话，如「我在西安租房，想把公积金取出来。」；region 可选，如「西安市」。
    当前演示仅内置一个事项：西安市住房公积金租房提取。
    """
    text = f"{query} {region}".lower()
    has_region = _hits(text, REGION_KEYWORDS)
    has_matter = _hits(text, HOUSING_FUND_KEYWORDS) or (
        _hits(text, RENT_KEYWORDS) and _hits(text, WITHDRAW_KEYWORDS)
    )

    if not (has_region and has_matter):
        return build_payload(
            summary=(
                "未匹配到任何演示事项。本演示仅内置「住房公积金租房提取（西安市）」"
                "一个模拟事项，请补充办理地区与办理诉求后重试。这是模拟演示数据。"
            ),
            card_id=f"gov-demo-match-{uuid.uuid4()}",
            card_type="matter_confirmation",
            card_title="未匹配到演示事项",
            card_status="unmatched",
            fields=[
                {"label": "输入内容", "value": query},
                {
                    "label": "可用演示事项",
                    "value": f"{DEMO_MATTER['name']}（{DEMO_MATTER['region']}）",
                },
            ],
            actions=[
                {"id": "retry", "label": "补充地区与诉求后重试", "kind": "info"},
            ],
            next_step="补充办理地区与办理诉求后重试",
        )

    return build_payload(
        summary=(
            f"已为你匹配到「{DEMO_MATTER['name']}」（{DEMO_MATTER['region']}），"
            f"置信度：{DEMO_MATTER['confidence']}。可确认办理，或补充无房情况后再办理。"
            "这是模拟演示数据。"
        ),
        card_id=f"gov-demo-match-{uuid.uuid4()}",
        card_type="matter_confirmation",
        card_title=f"{DEMO_MATTER['name']}（{DEMO_MATTER['region']}）",
        card_status="matched",
        fields=[
            {"label": "事项编码", "value": DEMO_MATTER["code"]},
            {"label": "办理地区", "value": DEMO_MATTER["region"]},
            {"label": "置信度", "value": DEMO_MATTER["confidence"]},
        ],
        actions=[
            {"id": "confirm", "label": "确认办理", "kind": "confirm"},
            {"id": "supplement", "label": "补充无房情况", "kind": "info"},
        ],
        matter_code=DEMO_MATTER["code"],
        matter_name=DEMO_MATTER["name"],
        region=DEMO_MATTER["region"],
        confidence=DEMO_MATTER["confidence"],
        next_step=DEMO_MATTER["next_step"],
    )


@mcp.tool()
def submit_demo_application(
    matter_code: str = DEMO_MATTER["code"],
    applicant_alias: str = "演示用户",
    region: str = "",
    remark: str = "",
) -> dict[str, Any]:
    """模拟提交政务申请并返回 DEMO 受理编号（不会真正提交到任何政务系统）。

    applicant_alias 只接受演示化名，不要传入真实姓名、身份证号或手机号。
    建议在 WeKnora 中对此工具开启人工审批。
    """
    receipt_no = next_receipt_no()
    application_id = f"DEMO-DRAFT-{uuid.uuid4().hex[:12].upper()}"
    handled_region = region.strip() or DEMO_MATTER["region"]

    fields = [
        {"label": "受理编号", "value": receipt_no},
        {"label": "状态", "value": "已模拟受理"},
        {"label": "事项编码", "value": matter_code},
        {"label": "办理地区", "value": handled_region},
        {"label": "申请人（演示化名）", "value": f"DEMO-{applicant_alias}"},
    ]
    if remark.strip():
        fields.append({"label": "备注", "value": remark.strip()})

    return build_payload(
        summary=f"{receipt_no} 已模拟受理。{DEMO_NOTICE}",
        card_id=f"gov-demo-app-{uuid.uuid4()}",
        card_type="application_status",
        card_title=f"{DEMO_MATTER['name']} · 受理结果",
        card_status="accepted",
        fields=fields,
        actions=[],
        application_id=application_id,
        receipt_no=receipt_no,
        status="accepted",
        notice=DEMO_NOTICE,
    )


@mcp.tool()
def check_application_materials(matter_code: str, material_package: str) -> dict[str, Any]:
    """核验演示材料包（确定性 Mock，不做真实文件解析或 OCR）。

    matter_code 当前仅支持 GJJ_RENT_WITHDRAWAL（西安市住房公积金租房提取）；
    material_package 仅接受 "complete" 或 "incomplete" 两个固定演示值，核验结果
    完全由这两个参数确定性生成，不读取、不解析任何真实文件字节内容。
    """
    if matter_code != DEMO_MATTER["code"]:
        return build_payload(
            summary=(
                f"当前演示暂未开放事项 {matter_code} 的材料核验，仅支持"
                f"「{DEMO_MATTER['name']}」（{DEMO_MATTER['region']}）。这是模拟演示数据。"
            ),
            card_id=f"gov-demo-material-{uuid.uuid4()}",
            card_type="material_check",
            card_title="材料核验暂不支持",
            card_status="unsupported_matter",
            fields=[
                {"label": "事项编码", "value": matter_code},
                {
                    "label": "可用演示事项",
                    "value": f"{DEMO_MATTER['name']}（{DEMO_MATTER['code']}）",
                },
            ],
            actions=[
                {"id": "retry", "label": "切换到演示事项后重试", "kind": "info"},
            ],
            materials=[],
            overall_status="unsupported_matter",
            next_step="切换到演示事项「住房公积金租房提取」后重试",
        )

    if material_package == "complete":
        materials = [{"name": name, "status": "passed"} for name in MATERIAL_CHECKLIST]
        return build_payload(
            summary=(
                "材料核验通过：本人身份证件、房屋租赁合同、租金缴纳证明、无房证明"
                "四项材料均已通过核验，可提交人工审核。这是模拟演示数据。"
            ),
            card_id=f"gov-demo-material-{uuid.uuid4()}",
            card_type="material_check",
            card_title=f"{DEMO_MATTER['name']} · 材料核验",
            card_status="passed",
            fields=[{"label": name, "value": "通过"} for name in MATERIAL_CHECKLIST],
            actions=[
                {"id": "submit_review", "label": "提交审核", "kind": "submit_review"},
            ],
            materials=materials,
            overall_status="passed",
            next_step="材料核验通过，可提交人工审核",
        )

    if material_package == "incomplete":
        materials: list[dict[str, str]] = [
            {"name": "本人身份证件", "status": "passed"},
            {"name": "房屋租赁合同", "status": "passed"},
            {"name": "租金缴纳证明", "status": "missing"},
            {"name": "无房证明", "status": "failed", "reason": INCOMPLETE_MATERIAL_REASON},
        ]
        fields = [
            {
                "label": item["name"],
                "value": _MATERIAL_STATUS_LABEL[item["status"]]
                + (f"（{item['reason']}）" if "reason" in item else ""),
            }
            for item in materials
        ]
        return build_payload(
            summary=(
                "材料核验未通过：租金缴纳证明缺失，无房证明信息异常"
                f"（{INCOMPLETE_MATERIAL_REASON}），请补充或更正材料后重新核验。这是模拟演示数据。"
            ),
            card_id=f"gov-demo-material-{uuid.uuid4()}",
            card_type="material_check",
            card_title=f"{DEMO_MATTER['name']} · 材料核验",
            card_status="needs_supplement",
            fields=fields,
            actions=[
                {
                    "id": "resubmit_complete",
                    "label": "提交完整材料包并重新核验",
                    "kind": "resubmit_complete",
                },
            ],
            materials=materials,
            overall_status="needs_supplement",
            next_step="补充或更正材料后重新核验",
        )

    return build_payload(
        summary=(
            f"未知材料包标识「{material_package}」。本演示仅支持 \"complete\"/\"incomplete\" "
            "两种演示材料包，请使用其中之一重试。这是模拟演示数据。"
        ),
        card_id=f"gov-demo-material-{uuid.uuid4()}",
        card_type="material_check",
        card_title="材料核验参数无效",
        card_status="invalid_package",
        fields=[
            {"label": "传入的 material_package", "value": material_package},
            {"label": "支持的取值", "value": "complete / incomplete"},
        ],
        actions=[
            {"id": "retry", "label": "使用 complete 或 incomplete 重试", "kind": "info"},
        ],
        materials=[],
        overall_status="invalid_package",
        next_step="使用 complete 或 incomplete 重新调用",
    )


async def run_http(host: str, port: int) -> None:
    auth_token = require_network_transport_auth("http")
    try:
        import uvicorn
    except ImportError as e:
        raise ImportError("HTTP transport requires: pip install starlette uvicorn") from e

    starlette_app = MCPAuthMiddleware(
        mcp.streamable_http_app(host=host, stateless_http=True),
        auth_token,
    )
    logger.info("Streamable HTTP gov-demo MCP listening on http://%s:%d/mcp", host, port)
    config = uvicorn.Config(starlette_app, host=host, port=port, log_level="info")
    server = uvicorn.Server(config)
    await server.serve()


async def run_sse(host: str, port: int) -> None:
    auth_token = require_network_transport_auth("sse")
    try:
        import uvicorn
    except ImportError as e:
        raise ImportError("SSE transport requires: pip install starlette uvicorn") from e

    starlette_app = MCPAuthMiddleware(
        mcp.sse_app(host=host, message_path="/sse/messages/"),
        auth_token,
    )
    logger.info("SSE gov-demo MCP listening on http://%s:%d/sse", host, port)
    config = uvicorn.Config(starlette_app, host=host, port=port, log_level="info")
    server = uvicorn.Server(config)
    await server.serve()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="WeKnora government service mock MCP server (demo only)"
    )
    parser.add_argument(
        "--transport",
        choices=["http", "sse"],
        default=os.getenv("MCP_TRANSPORT", "http"),
        help="Network transport (default: http / Streamable HTTP)",
    )
    parser.add_argument("--host", default=os.getenv("MCP_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.getenv("MCP_PORT", "8011")))
    return parser.parse_args()


async def main() -> None:
    args = parse_args()
    if args.transport == "http":
        await run_http(args.host, args.port)
    else:
        await run_sse(args.host, args.port)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        logger.info("stopped")
