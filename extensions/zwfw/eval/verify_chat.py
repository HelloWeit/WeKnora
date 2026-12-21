"""Correlate two real console sessions with this Mock's JSONL without exporting chat history."""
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
from contract import SCHEMAS

CASES = json.loads((Path(__file__).parent / "cases.json").read_text())


def review(messages, log, case):
    users = [m for m in messages if m.get("role") == "user"]
    answers = [m for m in messages if m.get("role") == "assistant"]
    if len(users) != 1 or users[0]["content"].strip() != case["question"] or len(answers) != 1:
        raise ValueError("expected one fresh session with the exact evaluation question and one answer")
    answer = answers[0]
    calls, discovery = [], 0
    for step in answer.get("agent_steps", []):
        for call in step.get("tool_calls", []):
            discovery += call.get("name") == "discover_mcp_tools"
            result = (call.get("result") or {}).get("data") or {}
            fact = result.get("structured_content")
            if not isinstance(fact, dict) or not fact.get("traceId"):
                continue
            trace = fact["traceId"]
            if trace not in log:
                raise ValueError("session trace missing from Mock evidence")
            event = log[trace]
            target = call.get("target") or {}
            if (not call.get("id") or event["status"] != fact["status"] or event.get("releaseId") != fact.get("releaseId")
                    or target.get("tool_name", event["tool"]) != event["tool"] or fact.get("scope") != event.get("scope")
                    or event.get("sourceRefs") != fact.get("sourceRefs")):
                raise ValueError("tool step and Mock result disagree")
            calls.append({"call_id": call["id"], "mock": event, "data": fact.get("data", {})})
    if any(c["mock"]["tool"] not in SCHEMAS for c in calls):
        raise ValueError("unknown call")
    expected = case["tools"]
    if [c["mock"]["tool"] for c in calls if c["mock"]["tool"] in expected] != expected:
        raise ValueError("expected one fresh search followed by the material lookup")
    found, materials = [c for c in calls if c["mock"]["tool"] in expected]
    candidate = found["data"]["candidates"][0]
    event = materials["mock"]
    if candidate["handlingPointId"] != event["arguments"].get("handlingPointId"):
        raise ValueError("material query did not use the returned handling point")
    row = materials["data"]["materials"][0]
    release = {"A": "V11", "B": "V12"}[case["state"]]
    name, other, count = ("模拟材料甲", "模拟材料乙", 1) if case["state"] == "A" else ("模拟材料乙", "模拟材料甲", 2)
    answer_text = answer["content"]
    qty = str(count) + ("一" if count == 1 else "二两")
    if (event["releaseId"] != release or found["mock"]["releaseId"] != release or row["materialName"] != name
            or row["copies"].get("originalCopies") != count or event["materials"][0] != {"name": name, "copies": row["copies"]}
            or not all(v in answer_text for v in (release, name, candidate["region"]["name"])) or other in answer_text
            or not re.search(r"原件[^。\n]{0,16}[" + qty + r"]\s*份|[" + qty + r"]\s*份[^。\n]{0,8}原件", answer_text)):
        raise ValueError("material, copies, district, version or final answer failed the A/B comparison")
    return {"case":case["id"],"message":answer["id"],"answer":answer_text,"discovery_steps":discovery,
            "handling_point":candidate["handlingPointId"],"region":candidate["region"],"source":event["sourceId"],
            "calls":[{"id":c["call_id"], **c["mock"]} for c in calls]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", required=True)
    parser.add_argument("--tenant-id", type=int, required=True)
    parser.add_argument("--session-a", required=True)
    parser.add_argument("--session-b", required=True)
    parser.add_argument("--log", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.session_a == args.session_b or urlsplit(args.base_url).hostname not in ("localhost", "127.0.0.1"):
        parser.error("supply two different local test sessions")
    api = Api(args.base_url, args.tenant_id, {"Authorization":"Bearer " + os.environ["W1_JWT"]})
    entries = [json.loads(s) for s in args.log.read_text().splitlines()]
    log = {e["traceId"]:e for e in entries}
    if len(log) != len(entries):
        parser.error("duplicate Mock trace")
    reports = []
    for case, session in zip(CASES[:2], (args.session_a, args.session_b)):
        messages = api.request("GET", "/messages/" + quote(session, safe="") + "/load?limit=20")
        reports.append(dict(review(messages, log, case), session=session))
    if any(reports[0][k] != reports[1][k] for k in ("handling_point","region","source")):
        parser.error("comparison scope changed")
    if {e["traceId"] for e in reports[0]["calls"]} & {e["traceId"] for e in reports[1]["calls"]}:
        parser.error("two runs reused an upstream call")
    args.output.write_text(json.dumps(reports, ensure_ascii=False, indent=2) + "\n")
    print("Two console sessions match the A/B return values and distinct Mock traces. Review answer wording separately.")


if __name__ == "__main__":
    try:
        main()
    except (KeyError, ValueError, InitError, OSError) as err:
        raise SystemExit(str(err))
