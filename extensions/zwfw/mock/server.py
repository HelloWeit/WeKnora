"""Loopback-only, stateless Streamable HTTP MCP server for W1 synthetic publications."""
import argparse
import hmac
import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from contract import SCHEMAS, TOOLS, validate_arguments
from facts import Publication, REGIONS, SERVICES, SOURCE, STATES, stamp, trace

VERSIONS = ("2025-11-25", "2025-06-18", "2025-03-26")


def redact_args(args, publication):
    """Evidence files contain fixture IDs and known labels, never arbitrary user input."""
    safe = set(publication.nodes)
    for region in REGIONS.values():
        safe.update((region["name"], region["code"]))
    for name, item, aliases in SERVICES.values():
        safe.update((name, item, *aliases))
    safe.update(e["type"] for e in publication.edges)
    safe.update(("online", "offline", "pc", "mobile", "wechat", "alipay"))
    result = {}
    for key, value in args.items():
        if isinstance(value, list):
            result[key] = [v if v in safe else "[redacted]" for v in value]
        else:
            result[key] = value if type(value) is int or value in safe else "[redacted]"
    return result


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def respond(self, status, body=None):
        data = b"" if body is None else json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        if status == 401:
            self.send_header("WWW-Authenticate", "Bearer")
        if status == 405:
            self.send_header("Allow", "POST")
        if body is not None:
            self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if data:
            self.wfile.write(data)

    def authorized(self):
        if self.path != "/mcp":
            self.respond(404)
            return False
        origin = self.headers.get("Origin")
        if origin and urlsplit(origin).hostname not in ("127.0.0.1", "localhost", "::1"):
            self.respond(403)
            return False
        received = self.headers.get("Authorization", "").encode()
        if not hmac.compare_digest(received, self.server.bearer):
            self.respond(401)
            return False
        return True

    def do_GET(self):
        if self.authorized():
            self.respond(405)

    do_DELETE = do_GET

    def do_POST(self):
        if not self.authorized():
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 65536:
                self.respond(413)
                return
            req = json.loads(self.rfile.read(length))
            if not isinstance(req, dict) or req.get("jsonrpc") != "2.0" or not isinstance(req.get("method"), str):
                raise ValueError()
            params = req.get("params", {})
            if not isinstance(params, dict):
                raise ValueError()
        except (ValueError, UnicodeError):
            self.respond(400, {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid request"}})
            return
        method = req["method"]
        if "id" not in req:
            self.respond(202)
            return
        response = {"jsonrpc": "2.0", "id": req["id"]}
        if method == "initialize":
            offer = params.get("protocolVersion")
            result = {"protocolVersion": offer if offer in VERSIONS else VERSIONS[0], "capabilities": {"tools": {}},
                      "serverInfo": {"name": "ontology-gov-service", "version": "1.0"}}
        elif method == "ping":
            result = {}
        elif method == "tools/list":
            result = {"tools": TOOLS}
        elif method == "tools/call" and isinstance(params.get("name"), str) and params["name"] in SCHEMAS:
            result = self.call(params["name"], params.get("arguments", {}))
        else:
            unknown = method == "tools/call"
            response["error"] = {"code": -32602 if unknown else -32601, "message": "Unknown tool" if unknown else "Method not found"}
            self.respond(200, response)
            return
        response["result"] = result
        self.respond(200, response)

    def call(self, name, args):
        trace_id = trace()
        safe_args = {}
        try:
            validate_arguments(name, args)
            state = self.server.state_file.read_text().strip()
            if state not in STATES or state == "unavailable":
                raise OSError("unavailable")
            publication = Publication(state)
            safe_args = redact_args(args, publication)
            result = publication.query(name, args, trace_id)
            is_error = False
        except ValueError as err:
            result = {"status": "validation_failed", "message": str(err), "traceId": trace_id}
            is_error = True
        except OSError:
            safe_args = redact_args(args, Publication("A"))
            result = {"status": "unavailable", "message": "测试上游暂时无法查询", "traceId": trace_id}
            is_error = True
        log = {"time": stamp(), "method": "tools/call", "tool": name, "arguments": safe_args,
               "sourceId": SOURCE, "releaseId": result.get("releaseId"), "status": result["status"],
               "isError": is_error, "traceId": trace_id}
        if name == "list_materials" and not is_error:
            log["materials"] = [{"name": r["materialName"], "copies": r["copies"]}
                                for r in result["data"].get("materials", [])]
        if name == "search_handleable" and not is_error:
            log["candidateIds"] = [r["handlingPointId"] for r in result["data"].get("candidates", [])]
        log["scope"] = result.get("scope", {}).copy()
        for key in ("region", "channel"):
            if log["scope"].get(key):
                log["scope"][key] = safe_args.get("regionHint" if key == "region" and "regionHint" in args else key)
        log["sourceRefs"] = result.get("sourceRefs", [])
        with self.server.evidence.open("a", encoding="utf-8") as out:
            out.write(json.dumps(log, ensure_ascii=False) + "\n")
        return {"isError": is_error, "structuredContent": result,
                "content": [{"type": "text", "text": json.dumps(result, ensure_ascii=False)}]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=18743)
    parser.add_argument("--state-file", type=Path, required=True, help="operator-controlled file containing A, B, suspended or unavailable")
    parser.add_argument("--evidence", type=Path, required=True, help="JSONL with fixture-only business calls")
    args = parser.parse_args()
    token = os.environ.get("W1_MOCK_BEARER", "")
    if not token or not token.isascii() or args.state_file.read_text().strip() not in STATES:
        parser.error("require an ASCII test bearer and a valid fixture state")
    if args.evidence.resolve() == args.state_file.resolve():
        parser.error("state and evidence require different paths")
    with HTTPServer(("127.0.0.1", args.port), Handler) as server:
        server.state_file, server.evidence = args.state_file, args.evidence
        server.bearer = ("Bearer " + token).encode()
        print("MCP http://127.0.0.1:%d/mcp" % server.server_port, flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
