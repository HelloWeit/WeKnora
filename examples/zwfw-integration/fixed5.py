"""Resume the retained Huangling stack by container ID. No compose up, pull or build."""
import json
import re
import stat
import time
from ipaddress import IPv4Address
from urllib.error import HTTPError, URLError
from urllib.request import ProxyHandler, Request, build_opener

from run import AI, WK as WEKNORA_ROOT, HERE, Problem, atomic, file_digest, require

ONTO = "ontology-full-review-5"
WK = "zwfw-wk-5"
GATE = "zwfw-guide-gateway-5"
NET = ONTO + "_default"
RUNTIME = ONTO + "-runtime-1"
GROUPS = {
    "ontology": [ONTO + "-" + s + "-1" for s in ("database", "governance", "runtime", "web")],
    "higress": [GATE],
    "weknora": [WK + "-" + s + "-1" for s in ("postgres", "docreader", "redis", "app", "frontend")],
}
MIGRATION = ONTO + "-migration-1"
FORMAT = ('{"id":{{json .Id}},"image":{{json .Image}},"state":{{json .State.Status}},"exit":{{.State.ExitCode}},'
          '"health":"{{with (index .State "Health")}}{{.Status}}{{end}}",'
          '"project":"{{index .Config.Labels "com.docker.compose.project"}}",'
          '"owner":"{{index .Config.Labels "local.zwfw.integration"}}",'
          '"bindings":{{json .HostConfig.PortBindings}},"mounts":{{json .Mounts}},'
          '"networks":{{json .NetworkSettings.Networks}}}')
PORTS = {ONTO+"-database-1":("5432/tcp",25932), ONTO+"-governance-1":("8080/tcp",28580),
         RUNTIME:("8081/tcp",28581), ONTO+"-web-1":("80/tcp",28500),
         WK+"-app-1":("8080/tcp",28511), WK+"-frontend-1":("80/tcp",28510)}
VOLUMES = {ONTO+"-database-1":{ONTO+"_database-data"}, WK+"-postgres-1":{WK+"_postgres-data"},
           WK+"-redis-1":{WK+"_redis-data"}, WK+"-docreader-1":{WK+"_docreader-tmp"},
           WK+"-app-1":{WK+"_docreader-tmp", WK+"_data-files"}}


def snapshot(s, manifest, check_images):
    result = {}
    for name, pin in manifest.items():
        rc, output = s.docker("inspect", "--type", "container", "--format", FORMAT, name, soft=True)
        require(rc == 0, "无法读取原容器 " + name + "。请核对 Docker、本机容器及其状态。")
        rec = json.loads(output)
        owner = rec["owner"] == "5" if name == GATE else rec["project"] == (ONTO if name.startswith(ONTO+"-") else WK)
        require(owner and rec["image"] == pin["id"], name + " 的归属或镜像与保存清单不一致。")
        if check_images:
            rc, saved = s.docker("image", "inspect", "--format", "{{.Id}}|{{.Os}}/{{.Architecture}}", pin["tag"], soft=True)
            require(rc == 0 and saved == pin["id"]+"|"+pin["arch"], "本地镜像标识不符：" + pin["tag"])
        bindings = rec["bindings"] or {}
        port = PORTS.get(name)
        expected = {port[0]:[{"HostIp":"127.0.0.1","HostPort":str(port[1])}]} if port else {}
        if name == GATE:
            expected = {f"{p}/tcp": [{"HostIp": "127.0.0.1", "HostPort": str(host)}]
                        for p, host in ((8001, 28512), (8080, 28513))}
        require(bindings == expected, name + " 的对外绑定与专用本机端口不一致。")
        volumes = {m["Name"] for m in rec["mounts"] if m["Type"] == "volume"}
        require(volumes == VOLUMES.get(name, set()), name + " 的卷与原实例不一致。")
        if name in (GATE, WK+"-frontend-1"):
            src, dest = ("higress-outcome-data", "/data") if name == GATE else ("guide", "/usr/share/nginx/html/guide")
            require(any(m["Source"] == str(s.state/src) and m["Destination"] == dest for m in rec["mounts"]),
                    name+" 未挂载本机 5 号的 "+src)
        result[name] = rec
    require(set(result[GATE]["networks"]) == {NET, WK+"_console"} and set(result[RUNTIME]["networks"]) == {NET},
            "专用网关或本体网络有变化。")
    return result


def check_files(s, manifest):
    review = AI / ".local-data/full-review-5"
    paths = [s.state/f for f in ("owner.json","weknora.env","outcome-weknora-allowlist.json","redis.conf",
                                 "outcome-local-gateway.key","guide/config.js","guide/index.html",
                                 "higress-outcome-data/mcpbridges/default.yaml")]
    paths += [review/f for f in (".env","source-master-key","ports.yaml","huangling-outcome-test/compose.huangling-only.json")]
    paths += [AI/"deployment/postgres/00-roles.sh", WEKNORA_ROOT/"config/config.yaml"]
    paths += [s.state/"higress-outcome-data"/f for f in ("ingresses/mcp-server-medical-readonly.internal.yaml",
              "wasmplugins/mcp-server.internal.yaml", "wasmplugins/key-auth.internal.yaml")]
    for p in paths:
        require(p.is_file() and not p.is_symlink(), "缺少原实例文件：" + str(p))
    for line in (HERE/"fixed5-guide.sha256").read_text().splitlines():
        digest, relative = line.split()
        require(bool(re.fullmatch(r"index\.html|assets/[a-zA-Z0-9_-]+\.(?:js|css)",relative)), "导办文件清单包含未知路径。")
        asset = s.state/"guide"/relative
        require(asset.is_file() and not asset.is_symlink() and file_digest(asset) == digest,
                "5 号导办页面文件与验收版不一致：" + relative)
    agent = manifest[WK + "-app-1"]["agent"]
    templates = (
        (HERE / "5号只读导办提示.md", agent["prompt_sha256"]),
        (WEKNORA_ROOT / "extensions/zwfw/agent/system-prompt.md", agent["prompt_sha256"]),
        (HERE / "5号导办工具策略.example.json", agent["tool_policy_sha256"]),
    )
    for path, digest in templates:
        require(path.is_file() and not path.is_symlink() and file_digest(path) == digest,
                "5 号导办 Agent 的恢复模板与验收版不一致：" + path.name)


def check_route(s, containers, allow_update=False):
    runtime = containers[RUNTIME]["id"]
    nets = json.loads(s.docker("inspect","--format","{{json .NetworkSettings.Networks}}",runtime))
    ip = nets[NET]["IPAddress"]
    require(ip and IPv4Address(ip).is_private, "运行端还没有专用 Docker 网络地址。")
    members = json.loads(s.docker("network","inspect","--format","{{json .Containers}}",NET)) or {}
    allowed = {containers[name]["id"] for name in GROUPS["ontology"] + [GATE, MIGRATION]}
    require(set(members) <= allowed and members.get(runtime,{}).get("IPv4Address","").split("/")[0] == ip,
            "本体网络或运行端归属无法核对。")
    path = s.state / "higress-outcome-data/mcpbridges/default.yaml"
    require(path.resolve() == path, "网关上游文件须位于原 5 号挂载目录内。")
    body = path.read_text()
    # This retained MCPBridge contains only two registry addresses. Never load the
    # authentication plugin or its secrets. Replace exactly the original registry field.
    pattern = re.compile(r"(?m)^(  - name: medical-runtime\n    domain: )(\d{1,3}(?:\.\d{1,3}){3})(:8081\n    port: 80\n    type: static)$")
    matches = list(pattern.finditer(body))
    require(len(matches) == 1 and body.count("name: medical-runtime") == 1, "唯一的医疗运行端地址格式已改变，请核对本机 mcpbridges/default.yaml。")
    old = matches[0][2]
    if old != ip:
        gateway_state = s.docker("inspect","--format","{{.State.Status}}",containers[GATE]["id"])
        require(allow_update and gateway_state in ("exited","created"),
                f"网关记录 {old}:8081，专用运行端为 {ip}:8081。请先用本工具停止 5 号网关，再启动网关。")
        atomic(path, pattern.sub(lambda m: m[1]+ip+m[3], body), stat.S_IMODE(path.stat().st_mode))
        print(f"已将停止状态的 5 号网关内部上游由 {old}:8081 对齐到 {ip}:8081。")
    print("专用网关上游", ip + ":8081")


def http_status(url, post=False):
    request = Request(url, data=b"{}" if post else None, headers={"Content-Type":"application/json"})
    try:
        with build_opener(ProxyHandler({})).open(request, timeout=5) as r:
            code = r.status
    except HTTPError as err:
        code = err.code
        err.close()
    except (OSError, URLError):
        return None
    return code


def http_checks(s, groups):
    urls = []
    if "ontology" in groups:
        urls += [("http://127.0.0.1:28500/",{200}),("http://127.0.0.1:28580/actuator/health/readiness",{200}),
                 ("http://127.0.0.1:28581/actuator/health/readiness",{200})]
    if "weknora" in groups:
        urls += [("http://127.0.0.1:28511/health",{200}),("http://127.0.0.1:28510/login",{200}),
                 ("http://127.0.0.1:28510/guide/",{200})]
    if "higress" in groups:
        urls.append(("http://127.0.0.1:28512/", {200}))
        addr = s.docker("port",GATE,"8080/tcp")
        require(re.fullmatch(r"127\.0\.0\.1:\d+",addr), "网关宿主端口未绑定本机。")
        urls.append(("http://"+addr+"/mcp-servers/medical-readonly",{401,403}))
    for url, expected in urls:
        for _ in range(30):
            code = http_status(url, 200 not in expected)
            if code in expected: break
            time.sleep(1)
        else: raise Problem("接口未返回预期状态：" + url)
        print("就绪" if 200 in expected else "无凭据请求已被拒绝", f"HTTP {code}", url)


def fixed(s, args):
    groups = list(GROUPS) if args.stage in (None,"all") else [args.stage]
    order = [name for group in groups for name in GROUPS[group]]
    if args.action == "stop":
        order.reverse()
    require(not (args.live or args.tls or args.wasm), "固定 5 号使用已登记的本机 HTTP 路由，请省略网关初始化参数。")
    if args.dry_run:
        print("5 号离线计划",args.action, " → ".join(order))
        print("仅操作原容器，保留卷、镜像和挂载文件。migration 保持已完成。")
        return
    s.engine()
    manifest = json.loads((HERE / "fixed5-images.json").read_text())
    require(set(manifest) == {n for names in GROUPS.values() for n in names} | {MIGRATION}, "镜像清单与 5 号服务不一致。")
    rollbacks = manifest[RUNTIME].get("stopped_rollback_ids", [])
    require(isinstance(rollbacks, list) and all(isinstance(cid, str) and re.fullmatch(r"[a-f0-9]{64}", cid)
                                               for cid in rollbacks), "运行端回退清单须使用完整容器 ID。")
    require(s.owned(stopped_runtime_rollbacks=rollbacks), "找不到 5 号原实例的归属标记。")
    rows = snapshot(s, manifest, args.action != "stop")
    if args.action != "stop":
        require(rows[MIGRATION]["state"] == "exited" and rows[MIGRATION]["exit"] == 0, "请核对 5 号既有迁移记录。")
        check_files(s, manifest)
    elif groups == ["ontology"]:
        require(rows[GATE]["state"] == "exited", "请先停止 5 号网关，再单独停止本体。")
    if args.action in ("status","preflight"):
        for name,row in rows.items():
            print(name, row["state"], row["health"] or "")
        if all(rows[name]["state"] == "running" for name in GROUPS["ontology"]):
            check_route(s,rows)
        live = [g for g in groups if all(rows[n]["state"] == "running" for n in GROUPS[g])]
        http_checks(s,live)
        return
    for name in order:
        row = rows[name]
        if args.action == "stop":
            if row["state"] in ("running","restarting","paused"):
                s.docker("stop",row["id"],timeout=150)
            continue
        if name == GATE: check_route(s,rows,allow_update=True)
        if row["state"] != "running":
            require(row["state"] in ("created","exited"),name+" 的当前状态需要先核实。")
            s.docker("start",row["id"],timeout=150)
        for _ in range(120):
            status=s.docker("inspect","--format",'{{.State.Status}}|{{with (index .State "Health")}}{{.Status}}{{end}}',row["id"])
            if status in ("running|healthy","running|"): break
            require(status.startswith("running|"),name+" 未能保持运行。")
            time.sleep(1)
        else: raise Problem(name+" 等待就绪超时。")
    if args.action == "start": http_checks(s,groups)
