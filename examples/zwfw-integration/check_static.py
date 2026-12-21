"""Offline contract checks. Does not call Docker, open ports or read runtime configuration."""
import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch
import fixed5
import gateway
import run


class OfflineChecks(unittest.TestCase):
    def test_fixed5_dry_run_never_initializes_an_instance(self):
        for action in ("preflight", "status", "start", "stop"):
            with self.subTest(action=action), patch("sys.argv", ["run.py", action, "--instance", "5", "--dry-run"]), \
                 patch("run.invoke", side_effect=AssertionError("process requested")), \
                 patch("run.static_checks", side_effect=AssertionError("fresh instance path")), \
                 contextlib.redirect_stdout(io.StringIO()):
                run.main()

    def test_fixed5_resume_and_stop_only_original_containers(self):
        order = [name for names in fixed5.GROUPS.values() for name in names]
        for action, expected in (("start",order),("stop",list(reversed(order)))):
            with self.subTest(action=action):
                stack = Mock()
                stack.docker.return_value = "running|healthy"
                rows = {name:{"id":"id-"+name,"state":"exited" if action=="start" else "running"} for name in order}
                rows[fixed5.MIGRATION] = {"id":"finished","state":"exited","exit":0}
                req = SimpleNamespace(stage=None,action=action,live=False,tls=False,wasm=None,dry_run=False)
                with patch("fixed5.snapshot",return_value=rows), patch("fixed5.check_files"), \
                     patch("fixed5.check_route"), patch("fixed5.http_checks"):
                    fixed5.fixed(stack,req)
                calls = [c.args for c in stack.docker.call_args_list if c.args[0] != "inspect"]
                self.assertEqual(calls, [(action,"id-"+name) for name in expected])

    def test_fixed5_ownership_skips_only_registered_exited_runtime_rollbacks(self):
        stack = run.Stack(5)
        current = "1" * 64
        rollback = "2" * 64
        workdir = run.AI / "deployment"
        for registered, state, accepted in ((True, "exited", True),
                                            (False, "exited", False),
                                            (True, "running", False)):
            with self.subTest(registered=registered, state=state):
                responses = [current + "\n" + rollback, f"runtime|{current}|exited|{workdir}",
                             f"runtime|{rollback}|{state}|{workdir}"]
                with patch.object(stack, "docker", side_effect=responses):
                    rollbacks = (rollback,) if registered else ()
                    if accepted:
                        self.assertEqual(stack.containers(stack.onto, stopped_runtime_rollbacks=rollbacks),
                                         {"runtime": (current, "exited")})
                    else:
                        with self.assertRaises(run.Problem):
                            stack.containers(stack.onto, stopped_runtime_rollbacks=rollbacks)

    def test_fixed5_changed_runtime_address_only_updates_the_stopped_owned_gateway(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp).resolve()
            p = base/"higress-outcome-data/mcpbridges/default.yaml"
            p.parent.mkdir(parents=True)
            old = "  - name: medical-runtime\n    domain: 172.21.0.4:8081\n    port: 80\n    type: static\n"
            p.write_text(old)
            rows = {n:{"id":n} for n in fixed5.GROUPS["ontology"]+[fixed5.GATE,fixed5.MIGRATION]}
            def check(state, update):
                stack=Mock(state=base)
                stack.docker.side_effect = [
                    json.dumps({fixed5.NET:{"IPAddress":"172.21.0.8"}}),
                    json.dumps({fixed5.RUNTIME:{"IPv4Address":"172.21.0.8/16"}}), state]
                with contextlib.redirect_stdout(io.StringIO()):
                    fixed5.check_route(stack,rows,allow_update=update)
            for state,update in (("exited",False),("running",True)):
                with self.subTest(state=state,update=update), self.assertRaises(run.Problem):
                    check(state,update)
                self.assertEqual(p.read_text(),old)
            check("exited",True)
            self.assertEqual(p.read_text(),old.replace("172.21.0.4","172.21.0.8"))

    def test_dry_runs_never_call_processes_network_or_instance(self):
        cases = [("preflight",), ("status",), ("start",), ("stop",),
                 ("start", "ontology"), ("start", "higress", "--tls"), ("start", "higress", "--live"),
                 ("start", "weknora"), ("stop", "weknora"), ("stop", "higress"), ("stop", "ontology")]
        with patch("run.invoke", side_effect=AssertionError("process requested")), \
             patch("run.socket.socket", side_effect=AssertionError("socket requested")), \
             patch.object(run.Stack, "owned", side_effect=AssertionError("state requested")):
            for args in cases:
                with self.subTest(args=args), patch("sys.argv", ["run.py", *args, "--dry-run"]), \
                     contextlib.redirect_stdout(io.StringIO()):
                    run.main()

    def test_reserved_instances(self):
        for n in (0, 1, 2, 100):
            with self.subTest(n=n), self.assertRaises(run.Problem):
                run.Stack(n)

    def test_unique_port_selection(self):
        s = run.Stack(36)
        self.assertEqual(s.ports["web"], 31600)
        self.assertEqual(s.ports["higress"], 31612)
        self.assertEqual(len(set(s.ports.values())), 7)
        self.assertTrue(set(s.ports.values()).isdisjoint(run.Stack(37).ports.values()))

    def test_lifecycle_cli_modes(self):
        for args in (["status", "all"], ["start", "weknora", "--live"], ["preflight", "--tls"]):
            with self.subTest(args=args), patch("sys.argv", ["run.py", *args, "--dry-run"]), self.assertRaises(run.Problem):
                run.main()

    def test_pinned_cluster_matches_both_tool_templates(self):
        cfg = gateway.render("172.26.0.7")["static_resources"]
        cluster, = cfg["clusters"]
        cluster_host = cluster["load_assignment"]["endpoints"][0]["lb_endpoints"][0]["endpoint"]["address"]["socket_address"]
        self.assertEqual((cluster["type"], cluster_host), ("STATIC", {"address": "172.26.0.7", "port_value": 8081}))
        hcm = cfg["listeners"][0]["filter_chains"][0]["filters"][0]["typed_config"]
        route = hcm["route_config"]["virtual_hosts"][0]["routes"][0]
        self.assertEqual((route["match"], route["route"]["cluster"]), ({"path": "/mcp"}, cluster["name"]))
        tools = json.loads(hcm["http_filters"][1]["typed_config"]["config"]["configuration"]["value"])["tools"]
        self.assertEqual([t["name"] for t in tools], ["search_handleable", "list_materials"])
        for tool, path in zip(tools, ("search-handleable", "materials")):
            tpl = tool["requestTemplate"]
            self.assertEqual(tpl["url"], "http://172.26.0.7:8081/api/runtime/facts/" + path)
            self.assertEqual({h["key"]: h["value"] for h in tpl["headers"]}["X-Ontology-Source-Id"], "c4-scene")
            self.assertTrue(tpl["argsToJsonBody"])
        self.assertEqual([p["name"] for p in tools[1]["args"] if p["required"]], ["handlingPointId", "region"])

    def test_route_refuses_unrelated_destinations(self):
        for value in ("127.0.0.1", "198.18.0.1", "example.invalid", "0.0.0.0", "::1"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                gateway.render(value)

    def test_plain_listener_only_accepts_public_markers(self):
        for kwargs in ({"bearer": "synthetic-check"}, {"basic": "synthetic-check"}):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                gateway.render("172.26.0.7", **kwargs)

    def test_tls_and_log_fields(self):
        r = gateway.render("172.26.0.7", tls=True)["static_resources"]
        chain = r["listeners"][0]["filter_chains"][0]
        self.assertEqual(chain["transport_socket"]["name"], "envoy.transport_sockets.tls")
        access = chain["filters"][0]["typed_config"]["access_log"][0]["typed_config"]["log_format"]["json_format"]
        self.assertNotIn("authorization", json.dumps(access).lower())
        self.assertEqual(set(access), {"request_id", "route", "cluster", "upstream", "status", "flags", "trace"})

    def test_mismatched_runtime_network_is_rejected(self):
        s = run.Stack(36)
        with patch.object(s, "containers", return_value={"runtime": ("test-runtime", "running")}), \
             patch.object(s, "docker", side_effect=["healthy", '{"other_network": {"IPAddress": "172.26.0.7"}}']), \
             self.assertRaises(run.Problem):
            s.target()

    def test_unowned_container_on_the_runtime_network_is_rejected(self):
        s = run.Stack(36)
        net = {s.onto+"_default": {"NetworkID": "net1", "IPAddress": "172.26.0.7"}}
        endpoints = {"runtime1": {"IPv4Address": "172.26.0.7/16"}, "unrelated": {"IPv4Address": "172.26.0.8/16"}}
        with patch.object(s, "containers", side_effect=[{"runtime": ("runtime1", "running")}, {}]), \
             patch.object(s, "docker", side_effect=["healthy", json.dumps(net), "net1", json.dumps(endpoints)]), \
             self.assertRaises(run.Problem):
            s.target()

    def test_stop_uses_only_captured_ids_and_keeps_volumes(self):
        s = run.Stack(36)
        with patch.object(s, "containers", return_value={"frontend": ("owned-ui", "running"), "postgres": ("owned-pg", "running")}), \
             patch.object(s, "docker") as docker, contextlib.redirect_stdout(io.StringIO()):
            s.stop_one(s.wk)
        self.assertEqual([c.args for c in docker.call_args_list], [("stop", "owned-ui"), ("stop", "owned-pg")])

    def test_synthetic_weknora_compose_scope(self):
        s = run.Stack(36)
        services = {n: {"networks": {"data": {}}} for n in run.WK_SERVICES}
        for n in ("app", "frontend", "docreader"):
            services[n].update(image=f"{s.wk}-{n}:checkout", build={"context": str(run.WK / "frontend" if n == "frontend" else run.WK)})
        for n, target in (("app", 8080), ("frontend", 80)):
            services[n]["ports"] = [{"host_ip": "127.0.0.1", "published": str(s.ports[n]), "target": target}]
        services["app"]["networks"]["console"] = {}
        services["frontend"]["networks"] = {"console": {}}
        services["app"]["environment"] = {"DB_HOST": "postgres", "DB_PORT": "5432", "DB_NAME": "weknora",
                                           "REDIS_ADDR": "redis:6379"}
        for n, target in (("postgres", "/var/lib/postgresql/data"), ("redis", "/data")):
            services[n]["volumes"] = [{"target": target, "source": n + "-data", "type": "volume"}]
        config = {"name": s.wk, "services": services, "networks": {n: {"name": s.wk+"_"+n, "internal": n == "data"}
                                                                   for n in ("console", "data")},
                  "volumes": {n: {"name": s.wk+"_"+n} for n in ("postgres-data", "redis-data", "data-files", "docreader-tmp")}}
        s.validate_wk_config(config)
        for subject, field, bad in ((config, "name", "unrelated"), (config["networks"]["data"], "internal", False),
                                    (config["volumes"]["postgres-data"], "external", True),
                                    (services["app"]["environment"], "DB_HOST", "other-db"),
                                    (services["frontend"]["ports"][0], "host_ip", "0.0.0.0"),
                                    (services["app"], "image", "release-image")):
            with self.subTest(field=field), patch.dict(subject, {field: bad}), self.assertRaises(run.Problem):
                s.validate_wk_config(config)

    def test_examples_are_unconfigured(self):
        proof = json.loads((run.HERE / "verified.example.json").read_text())
        auth = json.loads((run.HERE / "gateway-access.example.json").read_text())
        self.assertFalse(any(proof[k] for k in ("mcpUrl", "releaseId", "certificateSha256", "markerLogsClean",
                                                "stockWeKnoraTlsAndEgress", "onlyMedicalSource")))
        self.assertFalse(any(auth[k] for k in ("clientId", "secret", "bearer")))
        self.assertEqual(auth["sourceIds"], [gateway.SOURCE])


if __name__ == "__main__":
    unittest.main(verbosity=2)
