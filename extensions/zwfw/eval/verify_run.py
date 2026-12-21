"""Recheck saved W1 console turns against their original upstream JSONL. Read-only."""
import argparse
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import quote, urlsplit

PACK = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACK / "scripts"))
from initialize import Api, InitError


def contains_token(text, token):
    return re.search(r"(?<![\w-])" + re.escape(token) + r"(?![\w-])", text, re.ASCII) is not None


def reconcile(session, messages, mock):
    users = [m for m in messages if m.get("role") == "user"]
    answers = [m for m in messages if m.get("role") == "assistant"]
    if len(users) != 1 or len(answers) != 1:
        raise ValueError("expected one question and one answer")
    answer = answers[0]
    if (users[0]["content"] != session["question"] or answer.get("id") != session["message"]
            or answer.get("content") != session["answer"] or not answer.get("is_completed")
            or answer.get("model_id") != session["model_id"] or answer.get("agent_id") != session["agent_id"]):
        raise ValueError("stored question, answer or binding differs from the captured session")
    steps = [c for step in (answer.get("agent_steps") or []) for c in (step.get("tool_calls") or [])]
    expected_ids = {r["id"] for group in ("discoveries", "business_calls", "other_tools") for r in session[group]}
    if len(steps) != len(expected_ids) or {c["id"] for c in steps} != expected_ids:
        raise ValueError("tool steps differ from the captured session")
    if "ordered_call_ids" in session and [c["id"] for c in steps] != session["ordered_call_ids"]:
        raise ValueError("tool execution order differs from the captured session")
    by_id = {c["id"]:c for c in steps}
    for record in session["discoveries"]:
        call = by_id[record["id"]]
        arguments = call.get("args") or {}
        if (call["name"] != "discover_mcp_tools" or arguments.get("mode") != record["mode"]
                or arguments.get("tool_name") != record["tool"] or call["result"]["success"] != record["success"]):
            raise ValueError("directory discovery differs from the captured step")
    for record in session["other_tools"]:
        call = by_id[record["id"]]
        if call["name"] != record["name"] or call["result"]["success"] != record["success"]:
            raise ValueError("non-MCP tool differs from the captured step")
        if "options" in record:
            args = call.get("args") or {}
            if args.get("question") != record["question"] or (args.get("options") or []) != record["options"]:
                raise ValueError("clarification question or choices differ")
        if "session_arguments" in record:
            target = call.get("target") or {}
            result = call.get("result") or {}
            if (target.get("tool_name") != record["target"] or target.get("args") != record["session_arguments"]
                    or (result.get("error") or result.get("output") or "") != record["result_message"]):
                raise ValueError("untraced tool attempt differs")
    traces = []
    for record in session["business_calls"]:
        call = by_id[record["id"]]
        fact = ((call.get("result") or {}).get("data") or {}).get("structured_content") or {}
        if "session_arguments" in record and (call.get("target") or {}).get("args") != record["session_arguments"]:
            raise ValueError("MCP query arguments differ")
        event = mock.get(fact.get("traceId"))
        if (event != record["mock_record"] or call.get("name") != record["function"]
                or (call.get("target") or {}).get("tool_name") != record["tool"]
                or call["result"]["success"] != record["success"] or call["duration"] != record["duration_ms"]
                or fact != record["session_fact"] or record["tool"] != event["tool"]
                or fact["status"] != event["status"] or fact.get("releaseId") != event.get("releaseId")
                or fact.get("sourceRefs", []) != event["sourceRefs"]):
            raise ValueError("business call, return value or upstream trace differs")
        traces.append(event["traceId"])
    for edge in session.get("reviewed_edges", []):
        call = by_id[edge["call_id"]]
        graph = call["result"]["data"]["structured_content"]["data"]
        triple = (edge["from"], edge["type"], edge["to"])
        if triple not in {(e["from"], e["type"], e["to"]) for e in graph["edges"]}:
            raise ValueError("reviewed edge is missing from the recorded graph")
        line = edge["answer_line"]
        start, arrow, end = line.partition("→")
        if (line not in answer["content"].splitlines() or not arrow or not contains_token(start, edge["from"])
                or not contains_token(start, edge["type"]) or not contains_token(end, edge["to"])):
            raise ValueError("answer line does not reproduce the recorded edge direction")
    return traces


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", required=True)
    parser.add_argument("--tenant-id", type=int, required=True)
    parser.add_argument("--log", type=Path, required=True)
    parser.add_argument("--evidence", type=Path, default=Path(__file__).parent/"evidence/console-cases.json")
    args = parser.parse_args()
    target = urlsplit(args.base_url)
    if target.scheme not in ("http", "https") or target.hostname not in ("127.0.0.1", "localhost", "::1") or target.username or target.password or target.query or target.fragment or target.path not in ("", "/"):
        parser.error("use the isolated loopback WeKnora instance")
    token = os.environ.get("W1_JWT")
    if not token:
        parser.error("provide the test session owner's W1_JWT")
    api = Api(args.base_url, args.tenant_id, {"Authorization":"Bearer " + token})
    capture = json.loads(args.evidence.read_text())
    if api.request("GET", "/auth/me")["tenant"]["id"] != args.tenant_id or capture["workspace"]["tenant_id"] != args.tenant_id:
        parser.error("test tenant mismatch")
    entries = [json.loads(line) for line in args.log.read_text().splitlines()]
    mock = {e["traceId"]:e for e in entries}
    if len(mock) != len(entries):
        parser.error("duplicate upstream trace")
    sessions, used = set(), set()
    for row in capture["cases"]:
        sid = row["session"]
        if sid in sessions:
            parser.error("duplicate session")
        sessions.add(sid)
        history = api.request("GET", "/messages/" + quote(sid, safe="") + "/load?limit=30")
        traces = reconcile(row, history, mock)
        if len(traces) != len(set(traces)) or used.intersection(traces):
            parser.error("upstream trace reused across calls")
        used.update(traces)
    print(f"{len(sessions)} console sessions and {len(used)} distinct business traces match. Includes failed samples.")


if __name__ == "__main__":
    try:
        main()
    except (InitError, OSError, ValueError, KeyError) as error:
        raise SystemExit(str(error))
