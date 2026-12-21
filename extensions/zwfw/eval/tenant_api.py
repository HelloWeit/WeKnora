"""Real API acceptance. Run only against a disposable loopback WeKnora with RBAC enforced."""
import argparse
import json
import os
import secrets
import subprocess
import sys
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import ProxyHandler, Request, build_opener

PACK = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACK / "scripts"))
from initialize import NoRedirect


def run(args):
    base = args.base_url.rstrip("/")
    if urlsplit(base).hostname not in ("127.0.0.1", "localhost"):
        raise ValueError("requires a disposable loopback instance")
    folder = args.run_dir
    folder.mkdir(mode=0o700, parents=True, exist_ok=False)
    events, actors = [], {}
    opener = build_opener(ProxyHandler({}), NoRedirect())
    tag = secrets.token_hex(4)

    def request(label, method, path, payload=None, who=None, tenant=None, expect=(200,)):
        headers = {"Content-Type": "application/json"}
        if who:
            headers.update(actors[who]["headers"])
        if tenant:
            headers["X-Tenant-ID"] = str(tenant)
        body = json.dumps(payload).encode() if payload is not None else None
        req = Request(base + "/api/v1" + path, body, headers, method=method)
        try:
            with opener.open(req, timeout=35) as response:
                status, data = response.status, json.load(response)
        except HTTPError as err:
            status = err.code
            data = json.load(err)
        events.append({"check": label, "principal": who or "new synthetic account", "method": method,
                       "path": path, "status": status})
        (folder / "http.json").write_text(json.dumps(events, ensure_ascii=False, indent=2) + "\n")
        if status not in expect:
            raise AssertionError((label, status, expect))
        return data

    for name in ("owner", "admin", "contributor", "viewer", "outsider"):
        email = f"w1-{tag}-{name}@example.invalid"
        password = "W1!" + secrets.token_urlsafe(18)
        request("register synthetic account", "POST", "/auth/register",
                {"email": email, "username": f"w1-{tag}-{name}", "password": password}, expect=(201,))
        login = request("login", "POST", "/auth/login", {"email": email, "password": password})
        actors[name] = {"email": email, "password": password, "headers": {"Authorization": "Bearer " + login["token"]}}
    tenant = request("create test workspace", "POST", "/tenants", {"name": "W1-api-" + tag}, "owner", expect=(201,))["data"]["id"]
    foreign = request("create second workspace", "POST", "/tenants", {"name": "W1-other-" + tag}, "outsider", expect=(201,))["data"]["id"]
    for role in ("viewer", "contributor", "admin"):
        request("add test member", "POST", f"/tenants/{tenant}/members", {"email": actors[role]["email"], "role": role},
                "owner", tenant, (200, 201))
    capabilities = {"chat": ["chat"], "agent_only": ["manage_agents"], "mcp_only": ["manage_mcp_services"],
                    "both": ["manage_agents", "manage_mcp_services"]}
    for name, caps in capabilities.items():
        data = request("create scoped test key", "POST", f"/tenants/{tenant}/api-keys",
                       {"name": "w1-" + name, "capabilities": caps, "full_access": False}, "owner", tenant, (201,))["data"]
        actors[name] = {"headers": {"X-API-Key": data["token"]}}

    def init(role="both", receipt="receipt.json", ok=True):
        env = dict(os.environ)
        env.pop("W1_JWT", None)
        env.pop("W1_API_KEY", None)
        headers = actors[role]["headers"]
        if "X-API-Key" in headers:
            env["W1_API_KEY"] = headers["X-API-Key"]
        else:
            env["W1_JWT"] = headers["Authorization"][7:]
        cmd = [sys.executable, "-B", str(PACK / "scripts/initialize.py"), "--base-url", base, "--tenant-id", str(tenant),
               "--mcp-url", args.mcp_url, "--receipt", str(folder / receipt), "--model-id", args.model_id]
        result = subprocess.run(cmd, capture_output=True, text=True, env=env, timeout=120)
        if (result.returncode == 0) != ok:
            raise AssertionError(("initializer", role, result.returncode, result.stderr.strip()))
        return json.loads(result.stdout) if ok else result.stderr.strip()

    def counts():
        return [len(request("resource count", "GET", path, who="admin", tenant=tenant)["data"])
                for path in ("/mcp-services", "/agents")]

    before = counts()
    first = init()
    once = counts()
    second = init()
    twice = counts()
    assert once == [n + 1 for n in before] and twice == once
    assert (first["mcp"], first["agent"], second["mcp"], second["agent"]) == ("created", "created", "reused", "reused")
    assert (first["mcp_id"], first["agent_id"]) == (second["mcp_id"], second["agent_id"])
    mid, aid = first["mcp_id"], first["agent_id"]
    mcp, agent = "/mcp-services/" + mid, "/agents/" + aid
    for role in ("viewer", "contributor", "admin"):
        request("JWT reads MCP tools", "GET", mcp + "/tools", who=role, tenant=tenant)
        request("JWT reads agent", "GET", agent, who=role, tenant=tenant)
        expected = (200,) if role == "admin" else (403,)
        request("JWT tests MCP connection", "POST", mcp + "/test", {}, role, tenant, expected)
        request("JWT refreshes shared metadata", "POST", mcp + "/metadata/refresh", {}, role, tenant, expected)
    request("Viewer cannot create agent", "POST", "/agents", {"name": "W1-permission-trial"}, "viewer", tenant, (403,))
    created = request("Contributor creates agent", "POST", "/agents", {"name": "W1-permission-trial"}, "contributor", tenant, (201,))["data"]["id"]
    request("creator edits own agent", "PATCH", "/agents/" + created, {"description": "测试"}, "contributor", tenant)
    request("noncreator cannot edit", "PATCH", agent, {"description": "测试"}, "contributor", tenant, (403,))
    request("Admin edits another creator's agent", "PATCH", "/agents/" + created, {"description": "测试维护"}, "admin", tenant)
    for role in ("chat", "agent_only", "mcp_only", "both"):
        has_mcp = role in ("mcp_only", "both")
        request("key lists MCP", "GET", "/mcp-services", who=role, tenant=tenant, expect=(200,) if has_mcp else (403,))
        request("key manages MCP", "POST", mcp + "/metadata/refresh", {}, role, tenant, (200,) if has_mcp else (403,))
        request("key writes agent", "PATCH", "/agents/" + created, {"description": "权限测试"}, role, tenant,
                (200,) if role in ("agent_only", "both") else (403,))
    for path in (mcp, agent):
        request("other workspace isolates resource", "GET", path, who="outsider", tenant=foreign, expect=(403, 404))
    same_name = init(receipt="unowned.json", ok=False)
    assert "collision" in same_name
    intent = json.loads((folder / "receipt.json").read_text())
    intent["mcp"] = {"pending": True}
    (folder / "uncertain.json").write_text(json.dumps(intent))
    assert "unresolved" in init(receipt="uncertain.json", ok=False)
    durable = counts()
    approvals = request("approval baseline", "GET", mcp + "/tool-approvals", who="admin", tenant=tenant)["data"]
    request("user edits test service", "PUT", mcp, {"usage_instructions": "维护人员自定义的服务说明"}, "admin", tenant)
    assert "configuration preserved" in init(ok=False)
    request("user edits test agent", "PATCH", agent, {"system_prompt": "维护人员自定义的提示词"}, "admin", tenant)
    assert "configuration preserved" in init(ok=False)
    after_mcp = request("read preserved service", "GET", mcp, who="admin", tenant=tenant)["data"]
    after_agent = request("read preserved agent", "GET", agent, who="admin", tenant=tenant)["data"]
    assert after_mcp["usage_instructions"] == "维护人员自定义的服务说明" and after_mcp["credentials"]["token"]["configured"]
    assert after_agent["config"]["system_prompt"] == "维护人员自定义的提示词"
    assert approvals == request("unchanged approval settings", "GET", mcp + "/tool-approvals", who="admin", tenant=tenant)["data"]
    assert durable == counts()
    report = {"level": "real WeKnora API + Mock directory", "tenant": tenant, "foreign_tenant": foreign, "first": first,
              "second": second, "counts_mcp_agent": [before, once, twice], "preserved": ["service instructions", "agent prompt",
              "credential presence", "tool approval settings"], "no_duplicate_on_uncertain_or_collision": True,
              "http": events}
    (folder / "result.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"tenant": tenant, "http_observations": len(events), "counts": [before, once, twice]}))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--base-url", required=True)
    p.add_argument("--mcp-url", required=True)
    p.add_argument("--run-dir", type=Path, required=True, help="new directory for this isolated run")
    p.add_argument("--model-id", default="", help="may be empty only for management tests without model generation")
    run(p.parse_args())
