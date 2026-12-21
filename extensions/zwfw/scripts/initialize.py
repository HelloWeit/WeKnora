"""Provision one W1 MCP service and one agent via the existing WeKnora tenant API."""
import argparse
import hashlib
import json
import os
import sys
import tempfile
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "mock"))
from contract import SCHEMAS


class InitError(Exception):
    pass


class ApiStatusError(InitError):
    def __init__(self, method, path, status):
        super().__init__(f"{method} {path}: HTTP {status}")
        self.status = status


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Api:
    def __init__(self, base, tenant, headers):
        self.base, self.tenant = base.rstrip("/"), tenant
        self.headers = dict(headers, **{"X-Tenant-ID": str(tenant), "Content-Type": "application/json"})
        self.opener = build_opener(ProxyHandler({}), NoRedirect())

    def request(self, method, path, body=None):
        encoded = None if body is None else json.dumps(body).encode()
        req = Request(self.base + "/api/v1" + path, data=encoded, headers=self.headers, method=method)
        try:
            with self.opener.open(req, timeout=30) as response:
                envelope = json.load(response)
        except HTTPError as err:
            raise ApiStatusError(method, path, err.code) from None
        except (URLError, TimeoutError, ValueError, OSError):
            raise InitError(f"{method} {path}: response unavailable or unreadable") from None
        if not isinstance(envelope, dict) or not envelope.get("success") or "data" not in envelope:
            raise InitError(f"{method} {path}: unexpected WeKnora response")
        return envelope["data"]


def save_receipt(path, doc):
    # Atomic replacement keeps a readable non-secret receipt after interruption.
    with tempfile.NamedTemporaryFile("w", dir=path.parent, delete=False) as out:
        temp = Path(out.name)
        try:
            json.dump(doc, out, ensure_ascii=False, indent=2)
            out.flush()
            os.fsync(out.fileno())
        except BaseException:
            temp.unlink(missing_ok=True)
            raise
    os.replace(temp, path)


def fingerprint(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def snapshot(kind, obj):
    keys = (("name", "description", "usage_instructions", "enabled", "transport_type", "url", "auth_config", "credentials", "updated_at")
            if kind == "mcp" else ("name", "description", "config"))
    # Store digests, never prompts, credential values or hidden response fields.
    return {key: fingerprint(obj[key]) for key in keys if key in obj}


def lookup(api, kind, route, name, rows, receipt):
    previous = receipt.get(kind)
    if previous and previous.get("id"):
        item = api.request("GET", route + "/" + previous["id"])
        if str(item.get("tenant_id")) != str(api.tenant) or item.get("id") != previous["id"]:
            raise InitError(f"{kind}: stored ID resolved outside the expected tenant")
        now = snapshot(kind, item)
        different = sorted(k for k in now.keys() & previous["fields"].keys() if now[k] != previous["fields"][k])
        if different:
            raise InitError(f"{kind}: user configuration preserved; changed fields: " + ", ".join(different))
        return item
    if previous or any(r.get("name") == name for r in rows):
        raise InitError(f"{kind}: unresolved creation or unowned name collision; nothing overwritten")
    return None


def create(api, kind, route, body, receipt, path):
    # A missing reply is ambiguous. Record intent before sending and never replay this POST blindly.
    receipt[kind] = {"pending": True}
    save_receipt(path, receipt)
    try:
        obj = api.request("POST", route, body)
    except ApiStatusError as err:
        if err.status in (400, 401, 403, 404, 405, 422):
            del receipt[kind]
            save_receipt(path, receipt)
        raise
    if not obj.get("id") or str(obj.get("tenant_id")) != str(api.tenant):
        raise InitError(f"{kind}: creation response missing tenant-scoped ID")
    receipt[kind] = {"id": obj["id"], "fields": snapshot(kind, obj)}
    save_receipt(path, receipt)
    return obj


def check_tools(tools):
    if len(tools) != len(SCHEMAS) or {t["name"] for t in tools} != set(SCHEMAS):
        raise InitError("MCP catalog must contain exactly the six ontology queries")
    for tool in tools:
        schema = tool.get("inputSchema") or {}
        expected = SCHEMAS[tool["name"]]
        if (tool.get("annotations", {}).get("readOnlyHint") is not True or
                set(schema.get("properties", {})) != set(expected["properties"]) or
                set(schema.get("required", [])) != set(expected["required"])):
            raise InitError("MCP read-only/parameter contract mismatch: " + tool["name"])


def initialize(args):
    jwt, key = os.environ.get("W1_JWT"), os.environ.get("W1_API_KEY")
    if bool(jwt) == bool(key):
        raise InitError("set exactly one of W1_JWT and W1_API_KEY")
    base = args.base_url.rstrip("/")
    url = urlsplit(base)
    if (url.scheme not in ("https", "http") or not url.hostname or url.username or url.password or url.query or url.fragment
            or (url.scheme == "http" and url.hostname not in ("localhost", "127.0.0.1", "::1"))):
        raise InitError("use a loopback HTTP or trusted HTTPS WeKnora base URL without credentials")
    mock_url = urlsplit(args.mcp_url)
    if (mock_url.scheme not in ("http", "https") or mock_url.hostname not in ("localhost", "127.0.0.1", "::1", "host.docker.internal")
            or mock_url.username or mock_url.password or mock_url.path != "/mcp" or mock_url.query or mock_url.fragment):
        raise InitError("W1 local stage expects the loopback Mock endpoint /mcp")
    api = Api(base, args.tenant_id, {"Authorization": "Bearer " + jwt} if jwt else {"X-API-Key": key})
    tenant = api.request("GET", "/auth/me").get("tenant") or {}
    if str(tenant.get("id")) != str(args.tenant_id):
        raise InitError("authenticated tenant differs from explicit target")
    identity = {"base_url": base, "tenant_id": args.tenant_id}
    receipt = json.loads(args.receipt.read_text()) if args.receipt.exists() else identity.copy()
    if any(receipt.get(k) != v for k, v in identity.items()):
        raise InitError("receipt belongs to a different endpoint or tenant")
    requested = {"model_id": args.model_id, "mcp_url": args.mcp_url, "kb_ids": sorted(args.kb_id),
                 "skill_config": args.skill_sandbox_config_id, "rerank_model_id": args.rerank_model_id}
    if "inputs" in receipt and receipt["inputs"] != fingerprint(requested):
        raise InitError("initialization inputs changed; existing configuration preserved")
    receipt["inputs"] = fingerprint(requested)
    agents = api.request("GET", "/agents")
    services = api.request("GET", "/mcp-services")
    agent_template = json.loads((ROOT / "agent/agent.json").read_text())
    # Check collisions on both names before creating either resource.
    agent = lookup(api, "agent", "/agents", agent_template["name"], agents, receipt)
    mcp = lookup(api, "mcp", "/mcp-services", "ontology-gov-service", services, receipt)
    if not mcp:
        token = os.environ.get("W1_MOCK_BEARER", "")
        if not token:
            raise InitError("W1_MOCK_BEARER required for first create")
        mcp = create(api, "mcp", "/mcp-services", {
            "name": "ontology-gov-service", "description": "合成已发布事项的只读查询",
            "enabled": True, "transport_type": "http-streamable", "url": args.mcp_url,
            "auth_config": {"auth_type": "bearer", "token": token},
            "usage_instructions": (ROOT / "agent/usage.md").read_text().strip(),
        }, receipt, args.receipt)
        mcp_action = "created"
    else:
        mcp_action = "reused"
    path = "/mcp-services/" + mcp["id"]
    check_tools(api.request("GET", path + "/tools"))
    directory = api.request("GET", path + "/metadata")
    if not directory or directory.get("stale"):
        directory = api.request("POST", path + "/metadata/refresh", {})
    check_tools(directory["tools"])
    if agent is None:
        cfg = agent_template["config"]
        cfg.update(model_id=args.model_id, mcp_services=[mcp["id"]],
                   system_prompt=(ROOT / "agent/system-prompt.md").read_text().strip())
        if args.kb_id:
            cfg.update(kb_selection_mode="selected", knowledge_bases=args.kb_id)
            cfg["allowed_tools"].extend(["search_knowledge", "read_document"])
            if args.rerank_model_id:
                cfg["rerank_model_id"] = args.rerank_model_id
        if args.skill_sandbox_config_id:
            available = api.request("GET", "/skills?" + urlencode({"sandbox_config_id": args.skill_sandbox_config_id}))
            if not any(s.get("name") == "zwfw-ontology-guide" for s in available):
                raise InitError("zwfw-ontology-guide is not installed for this tenant")
            cfg.update(skills_selection_mode="selected", selected_skills=["zwfw-ontology-guide"],
                       sandbox_config_id=args.skill_sandbox_config_id)
        agent = create(api, "agent", "/agents", agent_template, receipt, args.receipt)
        agent_action = "created"
    else:
        agent_action = "reused"
    cfg = agent["config"]
    if cfg.get("mcp_selection_mode") != "selected" or cfg.get("mcp_services") != [mcp["id"]]:
        raise InitError("stored agent binding differs; user configuration preserved")
    return {"tenant_id": args.tenant_id, "mcp_id": mcp["id"], "mcp": mcp_action,
            "agent_id": agent["id"], "agent": agent_action, "tool_count": len(SCHEMAS)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", required=True)
    parser.add_argument("--tenant-id", required=True, type=int)
    parser.add_argument("--mcp-url", required=True)
    parser.add_argument("--receipt", required=True, type=Path, help="persistent local receipt for this tenant")
    parser.add_argument("--model-id", required=True)
    parser.add_argument("--kb-id", action="append", default=[])
    parser.add_argument("--rerank-model-id")
    parser.add_argument("--skill-sandbox-config-id", help="existing sandbox config with the guide already installed")
    args = parser.parse_args()
    try:
        print(json.dumps(initialize(args), ensure_ascii=False))
    except (InitError, OSError, ValueError, KeyError) as err:
        parser.exit(1, str(err) + "\n")


if __name__ == "__main__":
    main()
