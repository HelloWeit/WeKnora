"""Local Mac integration launcher. Dry runs perform no Docker, network or write operations."""
import argparse
import base64
import hashlib
import ipaddress
import json
import os
import platform
import re
import secrets
import socket
import ssl
import stat
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

from gateway import GATEWAY, REDIS, SOURCE, WASM_SHA256, render

HERE = Path(__file__).resolve().parent
WK = HERE.parents[1]
AI = WK.parent / "ai-cmp"
PG = "paradedb/paradedb:v0.25.11-pg17"
AI_SERVICES = ("database", "migration", "governance", "runtime", "web")
WK_SERVICES = ("postgres", "redis", "docreader", "app", "frontend")
FILE_INPUTS = ((WK, "docker-compose.yml"), (WK, "docker/Dockerfile.app"),
               (WK, "docker/Dockerfile.docreader"), (WK, "frontend/Dockerfile"),
               (AI, "scripts/full-review.sh"), (AI, "scripts/full-review.py"),
               (AI, "deployment/compose.yaml"), (AI, "deployment/compose.full-review.yaml"),
               (AI, "deployment/Dockerfile.web"), (AI, "deployment/Dockerfile.backend"),
               (AI, "openspec/changes/archive/2026-12-03-deliver-published-objects-trial-admin-web/"
                    "evidence/local-pg-chrome-2026-12-03/fixtures.json"))


class Problem(Exception):
    pass


def require(condition, message):
    if not condition:
        raise Problem(message)


def invoke(args, env, *, soft=False, timeout=30):
    try:
        p = subprocess.run(list(map(str, args)), cwd=WK, env=env, stdout=subprocess.PIPE,
                           stderr=subprocess.PIPE, text=True, errors="replace", timeout=timeout)
    except FileNotFoundError:
        raise Problem(f"未找到 {args[0]}。请检查本机安装。") from None
    except subprocess.TimeoutExpired:
        raise Problem(f"{args[0]} 超时。先用 status 核对已完成的阶段。") from None
    if soft:
        return p.returncode, p.stdout.strip()
    # Command output can contain resolved environment variables. Never relay it on failure.
    require(p.returncode == 0, f"{Path(args[0]).name} 执行失败（退出 {p.returncode}）。核对本阶段的镜像、端口及本机配置。")
    return p.stdout.strip()


def private_file(path):
    m = path.lstat()
    require(stat.S_ISREG(m.st_mode) and m.st_uid == os.getuid() and not m.st_mode & 0o077,
            f"{path.name} 须为当前用户持有的私有普通文件（0600 或 0400）。")
    return path


def atomic(path, content, mode=0o600):
    # A bind-mounted file gets a new inode on replace. Gateway starts explicitly recreate the container.
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as out:
        tmp = Path(out.name)
        try:
            out.write(content.encode())
            out.flush()
            os.fchmod(out.fileno(), mode)
            os.replace(tmp, path)
        finally:
            if tmp.exists():
                tmp.unlink()


def file_digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def static_checks():
    for root, name in FILE_INPUTS:
        require((root / name).is_file(), f"缺少 {root / name}，请将两个检出放在同一父目录。")
    source = (AI / "scripts/full-review.py").read_text()
    require('PROJECT = "ontology-full-review"' in source and 'host + 100 * number' in source
            and '"database": (5432, 25432)' in source and '"web": (80, 28000)' in source,
            "full-review 的实例或端口契约有变化，请复核启动说明。")


class Stack:
    def __init__(self, number):
        require(3 <= number <= 99, "请选择 3–99 的专用编号，0、1、2 留给原体验实例。")
        self.n = number
        self.onto = f"ontology-full-review-{number}"
        self.wk = f"zwfw-wk-{number}"
        self.hg = f"zwfw-hg-{number}"
        self.state = Path.home() / "Library/Application Support/WeKnora-ZWFW-Integration" / str(number)
        self.owner = self.state / "owner.json"
        self.ports = {k: base + number * 100 for k, base in {
            "database": 25432, "governance": 28080, "runtime": 28081, "web": 28000,
            "frontend": 28010, "app": 28011, "higress": 28012}.items()}
        self.env = {k: os.environ[k] for k in ("PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "USER") if k in os.environ}
        self.env.update(WK_PROJECT=self.wk, ONTOLOGY_PROJECT=self.onto, STATE_DIR=str(self.state),
                        CONSOLE_PORT=str(self.ports["frontend"]), API_PORT=str(self.ports["app"]),
                        GATEWAY_PORT=str(self.ports["higress"]), LOCAL_UID=str(os.getuid()), LOCAL_GID=str(os.getgid()))
        self.projects = {self.onto: (AI / "deployment", AI_SERVICES), self.wk: (WK, WK_SERVICES),
                         self.hg: (HERE, ("higress",))}

    def docker(self, *args, **kw):
        return invoke(["docker", "--context", "desktop-linux", *args], self.env, **kw)

    def engine(self):
        require(platform.system() == "Darwin", "此启动器面向 Mac Docker Desktop。")
        rc, endpoint = self.docker("context", "inspect", "desktop-linux", "--format", "{{.Endpoints.docker.Host}}", soft=True)
        require(rc == 0 and endpoint.startswith("unix:///"), "请核对本机 Docker Desktop 的 desktop-linux Unix socket 上下文。")
        rc, details = self.docker("info", "--format", "{{.OperatingSystem}}|{{.Architecture}}", soft=True)
        require(rc == 0, "本机 Docker Desktop 引擎尚未就绪。打开 Desktop，待引擎启动后再运行 preflight。")
        osname, arch = details.split("|")
        require("Docker Desktop" in osname and arch in ("arm64", "aarch64", "x86_64", "amd64"),
                "未确认本机 Docker Desktop 的 Linux 架构。")
        version = self.docker("compose", "version", "--short")
        v = re.match(r"v?(\d+)\.(\d+)\.(\d+)", version)
        require(v and tuple(map(int, v.groups())) >= (2, 24, 4), "需要支持 !override 的 Compose 2.24.4 或更高版本。")
        print(f"Docker Desktop {arch}，Mac {platform.machine()}，Compose {version}。")
        return "arm64" if arch in ("arm64", "aarch64") else "amd64"

    def containers(self, project, *, stopped_runtime_rollbacks=()):
        want_dir, allowed = self.projects[project]
        ids = self.docker("ps", "-aq", "--filter", "label=com.docker.compose.project=" + project).splitlines()
        result = {}
        for cid in ids:
            fmt = ('{{index .Config.Labels "com.docker.compose.service"}}|{{.Id}}|{{.State.Status}}|'
                   '{{index .Config.Labels "com.docker.compose.project.working_dir"}}')
            svc, fullid, state, workdir = self.docker("inspect", "--format", fmt, cid).split("|")
            require(svc in allowed and Path(workdir).resolve() == want_dir.resolve(),
                    f"{project} 的服务或工作目录与本次实例不符。")
            if fullid in stopped_runtime_rollbacks:
                require(self.n == 5 and project == self.onto and svc == "runtime" and state == "exited",
                        f"{project} 登记的回退容器必须是已停止的 5 号运行端。")
                continue
            require(svc not in result, f"{project} 的服务 {svc} 有未登记的重复容器。")
            result[svc] = (fullid, state)
        return result

    def owned(self, create=False, *, stopped_runtime_rollbacks=()):
        identity = {"instance": self.n, "weknora": str(WK), "ontology": str(AI), "gateway": str(HERE)}
        if self.state.parent.is_symlink() or self.state.is_symlink() or self.owner.is_symlink():
            raise Problem("专用状态目录或归属文件不能是符号链接。")
        if self.state.exists():
            m = self.state.stat()
            require(stat.S_ISDIR(m.st_mode) and m.st_uid == os.getuid() and not m.st_mode & 0o077,
                    "专用状态目录须由当前用户持有且权限为 0700。")
        claimed = self.owner.exists()
        if claimed:
            require(json.loads(private_file(self.owner).read_text()) == identity, "本地实例标记属于另一检出。")
        expected = {self.onto: (["database-data"], ["default"]),
                    self.wk: (["postgres-data", "data-files", "docreader-tmp", "redis-data"], ["data", "console"]),
                    self.hg: ([], [])}
        for proj, (volumes, networks) in expected.items():
            rows = self.containers(proj, stopped_runtime_rollbacks=stopped_runtime_rollbacks if proj == self.onto else ())
            require(claimed or not rows, f"{proj} 已有容器，不能接管。请选择未使用的编号。")
            for kind, suffixes in (("volume", volumes), ("network", networks)):
                names = set(self.docker(kind, "ls", "--format", "{{.Name}}", "--filter", "name=" + proj + "_").splitlines())
                for suffix in suffixes:
                    resource = proj + "_" + suffix
                    if resource in names:
                        fmt = '{{index .Labels "com.docker.compose.project"}}|{{index .Labels "com.docker.compose.' + kind + '"}}'
                        labels = self.docker(kind, "inspect", "--format", fmt, resource)
                        require(claimed and labels == proj + "|" + suffix,
                                f"同名 {kind} {resource} 无本次归属，请换编号或核对状态。")
        if not claimed:
            require(not (AI / ".local-data" / f"full-review-{self.n}").exists(),
                    "ai-cmp 已保存同号实例配置。请选择其他编号。")
            require(not self.state.exists() or not any(self.state.iterdir()), "同号私有目录已有内容且缺少归属标记。")
            if create:
                self.state.mkdir(mode=0o700, parents=True, exist_ok=True)
                # Exclusive creation prevents replacing another checkout's identity.
                with self.owner.open("x") as f:
                    json.dump(identity, f)
        return claimed or create

    def port_check(self, project=None):
        for proj, (_, names) in self.projects.items():
            if project and proj != project:
                continue
            rows = self.containers(proj)
            for k in names:
                if k not in self.ports:
                    continue
                port = self.ports[k]
                if k in rows and rows[k][1] == "running":
                    target = {"frontend": 80, "app": 8080, "higress": 18080, "database": 5432,
                              "governance": 8080, "runtime": 8081, "web": 80}[k]
                    require(self.docker("port", rows[k][0], f"{target}/tcp") == f"127.0.0.1:{port}",
                            f"{proj}/{k} 的实际端口绑定不符。")
                else:
                    try:
                        with socket.socket() as sock:
                            sock.bind(("127.0.0.1", port))
                    except OSError:
                        raise Problem(f"本机端口 {port} 不可用。请换空闲编号，或核对占用者。") from None

    def compose(self, project, *args, tls=False, **kw):
        base = WK if project == self.wk else HERE
        # Avoid implicit loading of either checkout's .env.
        envfile = str(private_file(self.state / "weknora.env")) if project == self.wk else str(HERE / "compose.env")
        files = [WK / "docker-compose.yml", HERE / "weknora.override.yaml"] if project == self.wk else [HERE / "higress.compose.yaml"]
        if tls:
            files.append(HERE / "higress.tls.yaml")
        argv = ["compose", "--project-directory", str(base), "--env-file", envfile, "-p", project]
        for f in files:
            argv.extend(["-f", str(f)])
        return self.docker(*argv, *args, **kw)

    def target(self):
        rows = self.containers(self.onto)
        require(rows.get("runtime", ("", ""))[1] == "running", "专用 runtime 尚未运行。")
        cid = rows["runtime"][0]
        check = self.docker("inspect", "--format", "{{.State.Health.Status}}", cid)
        require(check == "healthy", "专用 runtime 尚未通过 readiness。")
        net = self.onto + "_default"
        networks = json.loads(self.docker("inspect", "--format", "{{json .NetworkSettings.Networks}}", cid))
        require(set(networks) == {net}, "runtime 连接的网络与独立 full-review 约定不符。")
        ip = networks[net]["IPAddress"]
        network_id = networks[net]["NetworkID"]
        require(self.docker("network", "inspect", "--format", "{{.Id}}", net) == network_id,
                "runtime 连接的网络身份有变化。")
        endpoints = json.loads(self.docker("network", "inspect", "--format", "{{json .Containers}}", net))
        approved = {row[0] for row in rows.values()} | {row[0] for row in self.containers(self.hg).values()}
        require(set(endpoints) <= approved and cid in endpoints
                and str(ipaddress.ip_interface(endpoints[cid]["IPv4Address"]).ip) == ip,
                "专用网络端点不唯一归属本次实例，或运行端地址不符。")
        require(self.docker("port", cid, "8081/tcp") == f"127.0.0.1:{self.ports['runtime']}", "runtime 的本机绑定不符。")
        return {"runtimeId": cid, "networkId": network_id, "address": ip, "sourceId": SOURCE}

    def image(self, ref, *, required=False):
        rc, image = self.docker("image", "inspect", "--format", "{{.Os}}/{{.Architecture}}", ref, soft=True)
        if required:
            require(rc == 0, f"缺少本机镜像 {ref}。请先按说明准备。")
            require(image in ("linux/amd64", "linux/arm64"), f"{ref} 的平台 {image} 未在本机方案中覆盖。")
            if image != "linux/" + self.arch:
                print(f"{ref} 为 {image}，引擎为 {self.arch}。能否运行须以当前 Desktop 实测为准。")
        return image if rc == 0 else "本机缓存未确认"

    def images(self):
        refs = {PG, REDIS, GATEWAY}
        for path in (AI / "deployment/Dockerfile.web", AI / "deployment/Dockerfile.backend",
                     WK / "docker/Dockerfile.app", WK / "docker/Dockerfile.docreader", WK / "frontend/Dockerfile"):
            refs.update(re.findall(r"^FROM\s+(?:--platform=\S+\s+)?([^\s]+)", path.read_text(), re.M | re.I))
        refs.update(re.findall(r"image:\s*(postgres:[^\s]+)", (AI / "deployment/compose.yaml").read_text()))
        return sorted(refs)

    def wasm(self, supplied=None, copy=False):
        dest = self.state / "mcp.wasm"
        source = supplied or dest
        require(not dest.is_symlink(), "专用目录里的 mcp.wasm 不能是符号链接。")
        require(source.is_file() and file_digest(source) == WASM_SHA256, "缺少 mcp-server 2.0.3 WASM 或字节摘要不符。")
        if copy and source.resolve() != dest.resolve():
            if dest.exists():
                require(file_digest(dest) == WASM_SHA256, "专用目录内已有不同的 WASM，请核对。")
            else:
                with dest.open("xb") as f:
                    f.write(source.read_bytes())
        return dest

    def start_ontology(self):
        if self.gateway_running():
            receipt = json.loads(private_file(self.state / "route.json").read_text())
            require(receipt["target"] == self.target(), "网关上游有变化，请先停止专用网关。")
            invoke([AI / "scripts/full-review.sh", "status", "--instance", self.n], self.env, timeout=90)
            print("沿用已运行且归属匹配的本体实例。重建前须先停止专用网关。")
            return
        self.port_check(self.onto)
        print(f"从 ai-cmp 当前源码构建 {self.onto}；首次执行会初始化并发布仓库合成样例。", flush=True)
        invoke([AI / "scripts/full-review.sh", "start", "--instance", self.n], self.env, timeout=7200)
        print(f"本体工作台 http://127.0.0.1:{self.ports['web']}/ ，医疗来源及发布版仍须核对。")

    def gateway_running(self):
        return self.containers(self.hg).get("higress", ("", ""))[1] == "running"

    def start_gateway(self, args):
        self.port_check(self.hg)
        self.image(GATEWAY, required=True)
        self.wasm(args.wasm, copy=True)
        rows = self.containers(self.onto)
        require(all(rows.get(k, ("", ""))[1] == "running" for k in ("database", "governance", "runtime", "web")),
                "本体全套服务须先就绪，才能检查本实例数据库、数据卷与上游。")
        # Reuse the upstream's live checks of database URL, account, volume, ports and HTTP readiness.
        invoke([AI / "scripts/full-review.sh", "status", "--instance", self.n], self.env, timeout=90)
        target = self.target()
        mode = "live-tls" if args.live else "marker-tls" if args.tls else "marker-http"
        receipt = self.state / "route.json"
        prior = json.loads(private_file(receipt).read_text()) if receipt.exists() else {}
        tls = args.tls or args.live
        record = {"mode": mode, "target": target}
        if tls:
            crt, key = self.state / "gateway.crt", private_file(self.state / "gateway.key")
            require(crt.is_file() and not crt.is_symlink(), "须提供专用服务端证书链。")
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            ctx.load_cert_chain(str(crt), str(key), password=lambda: b"")
            record["certificateSha256"] = file_digest(crt)
        if self.gateway_running():
            require(prior == record, "网关模式、证书或上游已变化。先停止本实例网关再配置。")
            print("网关已运行，沿用相同目标与配置；重新加载文件前须先停止网关。")
            return
        kwargs = {"tls": tls}
        if args.live:
            require(prior.get("target") == target and prior.get("mode") in ("marker-tls", "live-tls")
                    and prior.get("certificateSha256") == record["certificateSha256"],
                    "先对同一容器、网络和地址运行带证书的无密标记阶段。")
            verified = json.loads(private_file(self.state / "verified.json").read_text())
            url = urlsplit(verified["mcpUrl"])
            require(url.scheme == "https" and url.hostname and not url.username and not url.password
                    and url.path == "/mcp" and not url.query and not url.fragment
                    and verified["target"] == target and verified.get("releaseId")
                    and verified.get("certificateSha256") == record["certificateSha256"]
                    and all(verified.get(k) is True for k in ("markerLogsClean", "stockWeKnoraTlsAndEgress", "onlyMedicalSource")),
                    "请先记录实际日志、来源授权、发布版及 WeKnora 原生 HTTPS 检查。")
            auth = json.loads(private_file(self.state / "gateway-access.json").read_text())
            require(auth["sourceIds"] == [SOURCE] and all(isinstance(auth.get(k), str) and auth[k]
                    and auth[k].strip() == auth[k] and not any(ord(c)<32 for c in auth[k])
                    for k in ("clientId", "secret", "bearer")) and ":" not in auth["clientId"],
                    "临时 RUNTIME_CLIENT 须只授权医疗测试来源，网关须持有独立的入站令牌。")
            require(auth["bearer"] != "zwfw-public-marker-only", "真实阶段不能使用公开标记。")
            kwargs.update(bearer=auth["bearer"], basic=base64.b64encode(
                (auth["clientId"] + ":" + auth["secret"]).encode()).decode())
        atomic(self.state / "gateway.json", json.dumps(render(target["address"], **kwargs), ensure_ascii=False))
        self.compose(self.hg, "config", "--quiet", tls=tls)
        require(self.target() == target, "网关启动前运行端归属已变化。")
        try:
            self.compose(self.hg, "up", "-d", "--no-build", "--pull", "never", "--force-recreate", "higress", tls=tls)
            require(self.gateway_running() and self.target() == target, "启动后未能确认网关及同一上游。")
            atomic(receipt, json.dumps(record, indent=2))
        except (Problem, OSError, ValueError, KeyError):
            self.stop_one(self.hg)
            raise
        print(f"Higress 已运行，模式 {mode}。实际 MCP 请求和两端 trace 需单独核验。")

    def wk_files(self):
        envfile = self.state / "weknora.env"
        keys = {"DB_PASSWORD": 24, "REDIS_PASSWORD": 24, "SYSTEM_AES_KEY": 16, "SYSTEM_SIGNING_KEY": 32, "JWT_SECRET": 32}
        fixed = {"DB_USER": "weknora", "DB_NAME": "weknora", "STREAM_MANAGER_TYPE": "redis", "LOG_LEVEL": "warn"}
        if not envfile.exists():
            existing = self.docker("volume", "ls", "-q", "--filter", "label=com.docker.compose.project=" + self.wk)
            require(not existing and not self.containers(self.wk), "已有 WeKnora 数据或容器，须恢复原私有配置。")
            values = {**fixed, **{k: secrets.token_hex(n) for k, n in keys.items()}}
            atomic(envfile, "".join(f"{k}={v}\n" for k, v in values.items()))
        values = dict(line.split("=", 1) for line in private_file(envfile).read_text().splitlines())
        # Permit the default hosts plus the exact model endpoint in a per-instance file.
        extra_key = "SSRF_WHITELIST_EXTRA"
        allowed_extra = "searxng,qdrant,milvus,weaviate,doris-fe,doris-be,minio,open.bigmodel.cn"
        optional = {extra_key} if extra_key in values else set()
        require(set(values) == set(keys) | set(fixed) | optional
                and (not optional or values[extra_key] in (allowed_extra,
                    allowed_extra + (",zwfw-guide-gateway-3" if self.n == 3 else "")))
                and all(values[k] == v for k,v in fixed.items())
                and all(re.fullmatch("[0-9a-f]{"+str(2*n)+"}", values[k]) for k,n in keys.items()),
                "独立服务配置与生成格式不符，请恢复本实例配置。")
        redis = self.state / "redis.conf"
        content = f"appendonly yes\nrequirepass {values['REDIS_PASSWORD']}\n"
        # Redis drops to its image user. Host traversal is restricted by the 0700 parent.
        if redis.exists():
            require(not redis.is_symlink() and redis.read_text() == content, "Redis 与本实例的认证配置不一致。")
        else:
            atomic(redis, content, 0o444)
        guide = self.state / "guide"
        require(not guide.is_symlink(), "导办静态目录不能是符号链接。")
        guide.mkdir(exist_ok=True)
        guide.chmod(0o755)

    def validate_wk_config(self, config):
        services = config["services"]
        require(config.get("name") == self.wk and set(services) == set(WK_SERVICES), "合并结果的项目或服务范围不符。")
        for kind, names in (("volumes", ("postgres-data", "redis-data", "data-files", "docreader-tmp")),
                            ("networks", ("console", "data"))):
            for name in names:
                item = config[kind][name]
                require(item.get("name") == f"{self.wk}_{name}" and not item.get("external"),
                        f"{name} 必须由当前 WeKnora 项目创建与持有。")
        require(config["networks"]["data"].get("internal") is True, "WeKnora 数据网络须为内部网络。")
        db = services["app"]["environment"]
        require(db.get("DB_HOST") == "postgres" and str(db.get("DB_PORT")) == "5432"
                and db.get("DB_NAME") == "weknora" and db.get("REDIS_ADDR") == "redis:6379",
                "WeKnora 的持久化或 Redis 目标不在本实例内。")
        for name, volume, target in (("postgres", "postgres-data", "/var/lib/postgresql/data"),
                                     ("redis", "redis-data", "/data")):
            mounts = [m for m in services[name].get("volumes", []) if m["target"] == target]
            require(len(mounts) == 1 and mounts[0].get("type") == "volume" and mounts[0].get("source") == volume,
                    f"{name} 挂载的数据卷不是当前项目的专用卷。")
        for name, svc in services.items():
            require(not svc.get("container_name") and not svc.get("env_file"), "合并配置出现全局容器名或额外环境文件。")
            ports = [(p.get("host_ip"), str(p.get("published")), p.get("target")) for p in svc.get("ports", [])]
            expected = [("127.0.0.1", str(self.ports[name]), 80 if name == "frontend" else 8080)] if name in ("app", "frontend") else []
            require(ports == expected, f"{name} 端口不符合隔离要求。")
            nets = {"console", "data"} if name == "app" else {"console"} if name == "frontend" else {"data"}
            require(set(svc.get("networks", {})) == nets, f"{name} 网络不符合隔离要求。")
            if name in ("frontend", "app", "docreader"):
                context = WK / "frontend" if name == "frontend" else WK
                require(Path(svc["build"]["context"]).resolve() == context and svc["image"] == f"{self.wk}-{name}:checkout",
                        f"{name} 须从当前检出构建为本实例的本地镜像。")

    def start_wk(self):
        self.port_check(self.wk)
        rows = self.containers(self.wk)
        if all(rows.get(name, ("", ""))[1] == "running" for name in WK_SERVICES):
            print("本实例的 WeKnora 容器已运行。需要从当前检出重建时请先 stop weknora。")
            return
        for ref in (PG, REDIS):
            self.image(ref, required=True)
        self.wk_files()
        head = invoke(["git", "rev-parse", "--short=12", "HEAD"], self.env)
        self.env.update(COMMIT_ID_ARG=head, VITE_FRONTEND_COMMIT=head, DOCREADER_COMMIT_ID=head)
        self.validate_wk_config(json.loads(self.compose(self.wk, "config", "--format", "json", *WK_SERVICES)))
        print("构建本检出的 app、docreader、frontend，然后启动专用依赖和控制台。首次构建可能需要下载依赖。", flush=True)
        self.compose(self.wk, "build", "app", "docreader", "frontend", timeout=10800)
        self.compose(self.wk, "up", "-d", "--no-build", "--pull", "never", "--wait", "--wait-timeout", "360", *WK_SERVICES, timeout=600)
        self.port_check(self.wk)
        print(f"WeKnora 控制台 http://127.0.0.1:{self.ports['frontend']}/login ；模型与 MCP 在独立空间逐项配置。")

    def stop_one(self, proj):
        rows = self.containers(proj)
        services = {"ontology": ("web", "runtime", "governance", "migration", "database"),
                    "weknora": ("frontend", "app", "docreader", "redis", "postgres"), "higress": ("higress",)}
        order = services["ontology" if proj == self.onto else "weknora" if proj == self.wk else "higress"]
        for service in order:
            if service in rows and rows[service][1] in ("running", "restarting", "paused"):
                self.docker("stop", rows[service][0], timeout=120)
        print(f"{proj} 已停止或原未运行；保留容器、卷和专用配置。")

    def status(self):
        for proj in self.projects:
            rows = self.containers(proj)
            print(proj, "、".join(f"{s}={v[1]}" for s,v in rows.items()) or "无容器")
        if self.gateway_running():
            receipt = json.loads(private_file(self.state / "route.json").read_text())
            require(receipt["target"] == self.target(), "网关记录的上游与现状不一致，请停止专用网关。")
            print(f"网关模式 {receipt['mode']}，已核对运行端容器和地址。")
        print("完整联调状态须以真实 Agent 工具调用及两端 trace 逐项核验。")


def main():
    p = argparse.ArgumentParser(description="Mac 政务医疗材料独立联调环境")
    p.add_argument("action", choices=["preflight", "start", "status", "stop"])
    p.add_argument("stage", nargs="?", choices=["ontology", "higress", "weknora", "all"])
    p.add_argument("--instance", type=int, default=36)
    p.add_argument("--wasm", type=Path, help="本地已核对的 2.0.3 WASM 文件")
    modes = p.add_mutually_exclusive_group()
    modes.add_argument("--tls", action="store_true", help="用已提供的服务端证书启动无密标记网关")
    modes.add_argument("--live", action="store_true", help="核对已完成的运行证据后，启动专用 TLS 网关")
    p.add_argument("--dry-run", action="store_true")
    a = p.parse_args()
    require(not a.stage or a.action in ("start","stop"), "仅 start/stop 接受阶段。")
    require(not (a.tls or a.live) or (a.action == "start" and a.stage == "higress"), "TLS 模式仅用于 start higress。")
    os.umask(0o077)
    s = Stack(a.instance)
    if a.instance == 5:
        from fixed5 import fixed
        fixed(s, a)
        return
    static_checks()
    stage = a.stage or "all"
    if a.dry_run:
        print("离线计划", a.action, stage, "|", s.onto, s.hg, s.wk)
        print("阶段顺序：本体及依赖 → Higress → WeKnora。停止时反序，保留所有卷。")
        print("本机端口", json.dumps(s.ports, ensure_ascii=False), "\n专用配置目录", s.state)
        print("此模式不调用 Docker、不探测监听、不读凭据、不验证真实 HTTPS。")
        return
    arch = s.arch = s.engine()
    claimed = s.owned()
    if a.action == "preflight":
        s.port_check()
        for ref in s.images():
            found = s.image(ref)
            print(ref, found, "（架构须另核）" if found.startswith("linux/") and found != "linux/"+arch else "")
        if a.wasm or (s.state / "mcp.wasm").exists():
            s.wasm(a.wasm)
            print("WASM 字节摘要匹配。")
        else:
            print("待准备固定版本的 mcp.wasm。")
        print("本机配置目录", s.state, "已归属" if claimed else "尚未初始化")
        for name in ("weknora.env", "gateway.crt", "gateway.key", "verified.json", "gateway-access.json"):
            print(name, "存在（未读取内容）" if (s.state / name).is_file() else "尚未准备")
        print("真实 HTTPS 入口、证书信任及原生出站检查待明早现场核实。")
    elif a.action == "status":
        s.status()
    elif a.action == "start":
        require(invoke(["git", "branch", "--show-current"], s.env) == "feat/zwfw", "WeKnora 当前分支须为 feat/zwfw。")
        if not claimed:
            require(stage in ("ontology","all"), "先以 ontology 阶段建立专用实例归属。")
            s.port_check()
            s.owned(create=True)
        if stage in ("ontology","all"):
            s.start_ontology()
        if stage in ("higress","all"):
            s.start_gateway(a)
        if stage in ("weknora","all"):
            s.start_wk()
    elif claimed:
        if stage in ("weknora","all"):
            s.stop_one(s.wk)
        if stage in ("higress","all"):
            s.stop_one(s.hg)
        if stage in ("ontology","all"):
            require(not s.gateway_running(), "请先停止仍绑定该运行端的专用网关。")
            s.stop_one(s.onto)
    else:
        print("该编号尚未初始化，无需停止。")


if __name__ == "__main__":
    # fixed5 uses the same validation helpers and exception type as this entry point.
    sys.modules.setdefault("run", sys.modules[__name__])
    try:
        main()
    except Problem as e:
        sys.exit(str(e))
    except (OSError, ValueError, TypeError, KeyError, ssl.SSLError) as e:
        # Config parsing and TLS errors can contain credential or path details.
        sys.exit(f"专用配置或本机资源未就绪（{type(e).__name__}）。请按 README 核对当前阶段。")
