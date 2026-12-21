"""Static Higress 2.2.5 bootstrap, for this one source and these two published-fact queries."""
import base64
import ipaddress
import json

GATEWAY = ("higress-registry.cn-hangzhou.cr.aliyuncs.com/higress/gateway@"
           "sha256:a82de493902012ce6b555ecb2244156f3c73824474d67549144a7efa334d0299")
WASM_SHA256 = "7fd30274ecd5d52b5f3ec831368425b299a752f0565f4e8563f27cb82f07c687"
REDIS = "docker.io/library/redis@sha256:c9d92d840fd011c908f040592857c724ae6d877f2aba5c40ad963276507386b2"
SOURCE = "c4-scene"
MARKER = "zwfw-public-marker-only"
MARKER_BASIC = base64.b64encode(b"zwfw-invalid-marker:no-runtime-grant").decode()
CLUSTER = "isolated-medical-runtime"


def typed(name, **fields):
    return {"@type": "type.googleapis.com/" + name, **fields}


def header(name, value):
    return {"header": {"name": name, "string_match": {"exact": value}}}


def argument(name, description, required=True, choices=None):
    item = {"name": name, "type": "string", "description": description,
            "position": "body", "required": required}
    if choices:
        item["enum"] = choices
    return item


def render(address, *, bearer=MARKER, basic=MARKER_BASIC, tls=False):
    # The caller obtains this address from the positively identified Compose runtime.
    ip = ipaddress.IPv4Address(address)
    if not any(ip in ipaddress.ip_network(net) for net in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")):
        raise ValueError("运行端地址不在本次 Docker 私网范围。")
    if not tls and (bearer != MARKER or basic != MARKER_BASIC):
        raise ValueError("HTTP 监听仅允许无授权的公开标记。")
    endpoint = {"socket_address": {"address": str(ip), "port_value": 8081}}
    tools = []
    descriptions = [
        ("search_handleable", "search-handleable", "查找已发布的就医办理点",
         [argument("query", "事项名称"), argument("regionHint", "办理区划代码或全称", False,
                                             ["西安市", "610100", "合成市"])]),
        ("list_materials", "materials", "查询已定位办理点发布的材料",
         [argument("handlingPointId", "上一步返回的办理点 ID"), argument("region", "办理区划", choices=["610100"])])
    ]
    for name, path, description, args in descriptions:
        tools.append({"name": name, "description": description, "args": args,
                      "requestTemplate": {"method": "POST", "url": f"http://{ip}:8081/api/runtime/facts/{path}",
                                          "argsToJsonBody": True, "headers": [
                                              {"key": "Content-Type", "value": "application/json"},
                                              {"key": "Authorization", "value": "Basic " + basic},
                                              {"key": "X-Ontology-Source-Id", "value": SOURCE}]},
                      "responseTemplate": {"body": '{{gjson "data"}}'}})
    plugin = {"server": {"name": "medical-readonly", "type": "rest"}, "tools": tools}
    rbac = typed("envoy.extensions.filters.http.rbac.v3.RBAC", rules={"action": "ALLOW", "policies": {
        "medical-test": {"permissions": [{"and_rules": {"rules": [
            header(":method", "POST"), header(":path", "/mcp")]}}],
            "principals": [header("authorization", "Bearer " + bearer)]}}})
    wasm = typed("envoy.extensions.filters.http.wasm.v3.Wasm", config={
        "name": "mcp-server", "root_id": "mcp-server", "vm_config": {"vm_id": "medical-readonly",
        "runtime": "envoy.wasm.runtime.v8", "code": {"local": {"filename": "/opt/w1/mcp.wasm"}}},
        "configuration": typed("google.protobuf.StringValue", value=json.dumps(plugin, ensure_ascii=False))})
    access = typed("envoy.extensions.access_loggers.stream.v3.StdoutAccessLog", log_format={"json_format": {
        "request_id": "%REQ(X-REQUEST-ID)%", "route": "%ROUTE_NAME%", "cluster": "%UPSTREAM_CLUSTER%",
        "upstream": "%UPSTREAM_HOST%", "status": "%RESPONSE_CODE%", "flags": "%RESPONSE_FLAGS%",
        "trace": "%RESP(X-TRACE-ID)%"}})
    hcm = typed("envoy.extensions.filters.network.http_connection_manager.v3.HttpConnectionManager",
                stat_prefix="medical", codec_type="AUTO",
                access_log=[{"name": "envoy.access_loggers.stdout", "typed_config": access}],
                route_config={"name": "medical", "virtual_hosts": [{"name": "local", "domains": ["*"],
                    "routes": [{"name": "medical-readonly", "match": {"path": "/mcp"},
                                "route": {"cluster": CLUSTER, "timeout": "15s"}}]}]},
                http_filters=[{"name": "envoy.filters.http.rbac", "typed_config": rbac},
                              {"name": "envoy.filters.http.wasm", "typed_config": wasm},
                              {"name": "envoy.filters.http.router", "typed_config":
                               typed("envoy.extensions.filters.http.router.v3.Router")}])
    chain = {"filters": [{"name": "envoy.filters.network.http_connection_manager", "typed_config": hcm}]}
    if tls:
        cert = {"certificate_chain": {"filename": "/run/zwfw/tls.crt"},
                "private_key": {"filename": "/run/zwfw/tls.key"}}
        chain["transport_socket"] = {"name": "envoy.transport_sockets.tls",
            "typed_config": typed("envoy.extensions.transport_sockets.tls.v3.DownstreamTlsContext",
                                  common_tls_context={"tls_certificates": [cert]})}
    return {"node": {"id": "medical-test", "cluster": "medical-test"}, "static_resources": {
        "listeners": [{"name": "medical-mcp", "address": {"socket_address": {
            "address": "0.0.0.0", "port_value": 18080}}, "filter_chains": [chain]}],
        "clusters": [{"name": CLUSTER, "connect_timeout": "2s", "type": "STATIC", "lb_policy": "ROUND_ROBIN",
            "load_assignment": {"cluster_name": CLUSTER, "endpoints": [{"lb_endpoints": [
                {"endpoint": {"address": endpoint}}]}]}}]}}
