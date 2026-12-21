"""Exercise the real HTTP Mock with an ephemeral test bearer. No WeKnora or model needed."""
import argparse
import json
import os
import secrets
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener

ROOT = Path(__file__).resolve().parents[1]
SIX = {"search_handleable", "get_scene", "get_item", "get_handling_entry", "list_materials", "query_ontology_graph"}


def verify(output):
    secret = secrets.token_urlsafe(24)
    checks, calls = [], []
    with tempfile.TemporaryDirectory() as tmp:
        wd = Path(tmp)
        state, evidence = wd / "state", wd / "calls.jsonl"
        state.write_text("A")
        proc = subprocess.Popen([sys.executable, "-B", str(ROOT / "mock/server.py"), "--port", "0", "--state-file", str(state),
                                 "--evidence", str(evidence)], stdout=subprocess.PIPE, text=True,
                                env=dict(os.environ, W1_MOCK_BEARER=secret))
        try:
            line = proc.stdout.readline().strip()
            if not line.startswith("MCP http://127.0.0.1:"):
                raise RuntimeError("Mock did not start")
            endpoint, opener = line.split(" ", 1)[1], build_opener(ProxyHandler({}))
            seq = 0

            def rpc(method, params, bearer=secret):
                nonlocal seq
                seq += 1
                payload = {"jsonrpc": "2.0", "id": seq, "method": method, "params": params}
                headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
                if bearer is not None:
                    headers["Authorization"] = "Bearer " + bearer
                req = Request(endpoint, json.dumps(payload).encode(), headers)
                with opener.open(req, timeout=5) as res:
                    frame = json.load(res)
                    assert frame["jsonrpc"] == "2.0" and frame["id"] == seq
                    return frame

            def call(name, args, status="ok", error=False):
                result = rpc("tools/call", {"name": name, "arguments": args})["result"]
                data = result["structuredContent"]
                assert result["isError"] is error and data["status"] == status, (name, data)
                assert json.loads(result["content"][0]["text"]) == data
                assert data["traceId"] not in calls
                calls.append(data["traceId"])
                if not error:
                    assert set(data) == {"status", "message", "releaseId", "scope", "data", "sourceRefs", "observedAt", "traceId"}
                    assert data["scope"]["sourceId"] == "w1-synthetic-source"
                return data

            def checked(label, condition):
                assert condition, label
                checks.append(label)

            checked("handshake", rpc("initialize", {"protocolVersion": "2025-11-25"})["result"]["protocolVersion"] == "2025-11-25")
            tools = rpc("tools/list", {})["result"]["tools"]
            checked("exact-six", len(tools) == 6 and {t["name"] for t in tools} == SIX and
                    all(t["annotations"]["readOnlyHint"] and "sourceId" not in t["inputSchema"]["properties"] for t in tools))
            for credential, label in (("incorrect", "wrong-bearer"), (None, "missing-bearer")):
                try:
                    rpc("tools/list", {}, credential)
                except HTTPError as err:
                    checked(label, err.code == 401)
                else:
                    raise AssertionError("unauthenticated request accepted")
            for phase, material, copies, release in (("A", "模拟材料甲", 1, "V11"), ("B", "模拟材料乙", 2, "V12")):
                state.write_text(phase)
                found = call("search_handleable", {"query": "就医费用报销一件事", "regionHint": "测试办理区划"})
                candidate = found["data"]["candidates"][0]
                result = call("list_materials", {"handlingPointId": candidate["handlingPointId"]})
                row = result["data"]["materials"][0]
                checked(phase + "-material", (row["materialName"], row["copies"]["originalCopies"], result["releaseId"])
                        == (material, copies, release) and found["releaseId"] == release and bool(result["sourceRefs"]))
            for key, oid in (("sceneId", "med-scene"), ("itemId", "med-item")):
                by_id = call("list_materials", {key: oid, "region": "990101"})
                checked(key + "-materials", by_id["data"]["materials"][0]["materialName"] == "模拟材料乙")
            scene = call("get_scene", {"sceneId": "med-scene"})
            checked("scene-and-actions", scene["data"]["includedItems"] and scene["data"]["implementations"][0]["actions"])
            item = call("get_item", {"itemId": "med-item-01"})
            checked("item-detail", item["data"]["item"]["itemStatus"] == "active")
            entry = call("get_handling_entry", {"handlingPointId": "med-scene-01", "channel": "pc"})
            checked("entry", entry["data"]["handlingPoint"]["entries"]["onlineUrls"].get("pc"))
            blocked = call("get_handling_entry", {"handlingPointId": "med-scene-01", "channel": "wechat"}, "entry_unavailable")
            checked("channel-no-link-actions-still-visible", bool(blocked["data"]["handlingPoint"]["actions"]))
            graph = call("query_ontology_graph", {"objectId": "med-scene-01", "depth": 2, "relationTypes": ["joint_item_impl", "implements"]})
            checked("directed-graph", len(graph["data"]["edges"]) == 2 and {e["type"] for e in graph["data"]["edges"]} == {"joint_item_impl", "implements"})
            checked("empty-no-match", call("search_handleable", {"query": "未知合成事项"}, "no_match")["data"] == {})
            ambiguous = call("search_handleable", {"query": "残疾人服务一件事"}, "needs_clarification")
            checked("two-regions", len(ambiguous["data"]["candidates"]) == 2)
            old = call("get_handling_entry", {"handlingPointId": "dis-scene-02", "channel": "pc"})
            checked("active-empty-binding", old["data"]["handlingPoint"]["actions"] == [])
            for name, args in (("list_materials", {}), ("list_materials", {"itemId": "med-item", "sceneId": "med-scene"}),
                               ("query_ontology_graph", {"objectId": "med-item", "depth": 3}),
                               ("search_handleable", {"query": "就医", "sourceId": "untrusted"})):
                call(name, args, "validation_failed", True)
            checked("schema-denials", True)
            checked("unknown-tool-rejected", rpc("tools/call", {"name": "not_in_catalog", "arguments": {}})["error"]["code"] == -32602)
            state.write_text("suspended")
            p = call("search_handleable", {"query": "就医费用报销一件事"}, "suspended")
            paused = call("get_handling_entry", {"handlingPointId": "med-scene-01", "channel": "pc"}, "suspended")
            checked("suspended-is-a-business-result", not p["data"]["candidates"] and paused["data"]["handlingPoint"]["actions"] == [])
            state.write_text("unavailable")
            error = call("search_handleable", {"query": "就医"}, "unavailable", True)
            checked("upstream-error", "releaseId" not in error)
            log = [json.loads(s) for s in evidence.read_text().splitlines()]
            checked("correlated-evidence", [row["traceId"] for row in log] == calls)
            if output:
                output.write_text(json.dumps({"level": "Mock protocol only", "checks": checks, "calls": log},
                                             ensure_ascii=False, indent=2) + "\n")
            print(json.dumps({"checks": len(checks), "business_calls": len(calls), "level": "Mock protocol only"}))
        finally:
            proc.terminate()
            proc.wait(timeout=5)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path)
    verify(parser.parse_args().output)
