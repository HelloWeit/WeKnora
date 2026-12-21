# Mac 三方只读联调启动说明

黄陵联调用固定的 **5 号环境**。下次开机、暂停、查看入口，或准备迁往线上测试机，请直接看[5 号固定联调说明](5号固定联调.md)。

12 月 6 日先分段启动独立的本体、Higress 和 WeKnora，再配置测试来源和模型。首条业务用例为就医费用报销一件事，区划编码 `610100`。本目录提供启动脚本和无密配置样例。12 月 5 日仅做静态核对，明早须实测容器、证书、网络及问答。

## 1. 先看实例和端口

两仓放在同一父目录，WeKnora 选 `feat/zwfw`。在 Mac 终端执行下列命令。默认选实例 **36**；如编号或端口被占用，可在下列每条命令使用同一 `--instance N`（3 至 99）。脚本保留 0、1、2，不接管已有同号项目或数据卷。

```sh
cd ~/ai-project/WeKnora/examples/zwfw-integration
./run.sh preflight --dry-run
./run.sh start --dry-run
```

| 实例 36 的服务 | Mac 入口 | 数据和访问边界 |
| --- | --- | --- |
| 本体工作台 | `http://127.0.0.1:31600/` | `ontology-full-review-36` 独立 PG 卷。治理 31680、运行端 31681、PG 29032 均仅回环。 |
| Higress | `127.0.0.1:31612/mcp` | 初始为 HTTP 无密标记。只有网关加入上述本体项目网络，未开放 Envoy 管理端口。 |
| WeKnora 控制台 | `http://127.0.0.1:31610/login` | `zwfw-wk-36` 独立 PG、Redis、文件卷。后端 31611 仅回环。Redis、PG、docreader 无宿主端口。 |
| 现有导办页，可后配 | `http://127.0.0.1:31610/guide/` | 需先准备当前前端构建和本实例发布配置。与控制台共用已有前端服务。 |

上述地址为明早启动后的预期入口。WeKnora 的私有数据网络与本体网络分开；本机浏览器能够打开控制台，仅证明浏览器到控制台可达。12 月 5 日独立匿名 Chrome 验收已完成，本轮启动无需重跑。

## 2. 明早检查 Docker 和材料

打开 Docker Desktop，等待引擎可用，再执行 `./run.sh preflight`。该命令核对本机 `desktop-linux` Unix socket、引擎架构、Compose ≥ 2.24.4、项目归属、端口、构建基镜像、运行镜像及本地配置文件是否存在。它不会拉取镜像。显示“本机缓存未确认”时先核对相应镜像，首次源码构建可能还需要下载项目声明的编译依赖。脚本使用当前源码构建两仓服务，WeKnora 使用独立的本地镜像名。

- 本体复用 `ai-cmp/scripts/full-review.sh start --instance 36` 及其两个 Compose 文件。它自行生成 `ai-cmp/.local-data/full-review-36/`，并在新卷上通过项目正式流程初始化和发布 **abc-review-source** 的合成样例。首次启动会写这份新测试库。
- Higress Gateway **2.2.5** 固定 manifest `sha256:a82de493902012ce6b555ecb2244156f3c73824474d67549144a7efa334d0299`。官方 **plugins/mcp-server:2.0.3** 的 manifest 为 `sha256:9848a9b11fa253dc2f1b458acda652aa7dd7ee8dc6de31a25ab2a5bb6585a77b`，WASM 字节 SHA-256 为 `7fd30274ecd5d52b5f3ec831368425b299a752f0565f4e8563f27cb82f07c687`。如仍保留上轮文件，可用下面的路径。若临时文件已清理，先从上述批准的固定制品准备同摘要文件；启动器不从其他来源补下载。
- WeKnora 复用当前 `docker-compose.yml` 和 app、docreader、frontend 的 Dockerfile，仅用本目录覆盖项目名相关设置、网络、端口和卷。PG 沿用 `paradedb/paradedb:v0.25.11-pg17`，Redis 复用官方 7.0-alpine 的已验摘要。明早先备齐二者，启动阶段不会拉 WeKnora 发布版代替本地构建。
- 本体与 WeKnora 均使用新的测试账号和数据。WeKnora 私有配置在 `~/Library/Application Support/WeKnora-ZWFW-Integration/36/`，首次启动自动生成加密、签名、PG 和 Redis 配置。启动器不会继承仓库根目录的用户 `.env`，也不读取原 W1 的数据库或模型配置。

```sh
WASM=/private/tmp/weknora-mac-medical.d8DBj2y5/public/mcp.wasm
./run.sh preflight --wasm "$WASM"
```

只有在 12 月 6 日确认允许下载且上述运行镜像缺失时，才在本机终端按需执行相应命令。构建基镜像由各仓库 Dockerfile 指定。

```sh
docker --context desktop-linux pull paradedb/paradedb:v0.25.11-pg17
docker --context desktop-linux pull docker.io/library/redis@sha256:c9d92d840fd011c908f040592857c724ae6d877f2aba5c40ad963276507386b2
docker --context desktop-linux pull higress-registry.cn-hangzhou.cr.aliyuncs.com/higress/gateway@sha256:a82de493902012ce6b555ecb2244156f3c73824474d67549144a7efa334d0299
```

## 3. 分阶段启动

```sh
./run.sh start ontology
./run.sh status
./run.sh start higress --wasm "$WASM"
./run.sh status
./run.sh start weknora
./run.sh status
```

**本体。** 在本体工作台核对专用实例和 `ontology_c2_rebuild_test`。默认体验样例与本轮授权来源 `c4-scene` 不同。在专用实例用已有治理、发布和权限接口准备或核对医疗合成数据。归档参照物为 ai-cmp 的 `openspec/changes/archive/2026-12-03-deliver-published-objects-trial-admin-web/evidence/local-pg-chrome-2026-12-03/release-pack-c4-scene-V8.json`。这份历史发布包用于对照，不能直接当作新实例的当前发布版。记下实际来源、区划、办理点和发布版本。样例曾把 610100 命名为“合成市”；群众说“西安”或“看病报销”时，如无匹配应如实记录。初始凭据只在本机专用配置中查看，勿贴入回执。

**Higress。** 初始模式 `marker-http` 只使用公开的无权限标记。脚本先让原 full-review 脚本复核数据库连接、卷、端口和就绪状态，再交叉核对 runtime 容器 ID、专用网络 ID、实时私网 IP 及网络成员。Envoy 的 STATIC cluster 和两项请求模板使用同一个已核实的 IP 与 8081 端口，来源头固定为 `c4-scene`。端点不接受手填上游 URL。暂缺 WASM 或合规 HTTPS 条件时，仍可单独执行 `start weknora` 准备控制台。整体 `start` 也按本体、网关、WeKnora 顺序执行，遇到缺项时停在该阶段。

| MCP 工具 | 固定运行端 REST | 实际入参 |
| --- | --- | --- |
| `search_handleable` | `POST /api/runtime/facts/search-handleable` | 群众诉求 `query`，可选 `regionHint` |
| `list_materials` | `POST /api/runtime/facts/materials` | 上一步返回的 `handlingPointId` 与 `region=610100` |

**WeKnora。** 在新控制台创建隔离测试空间，录入获准的测试模型，使用 `glm-5.2`。新实例的出站规则由当前项目提供，脚本不迁移原 W1 的模型密钥或白名单。模型端点若未通过默认策略，停在模型配置步骤。可先准备只读 Agent，等待符合条件的网关入口。

**查状态与停机。** `status` 只列本实例的服务、状态和已核实的路由身份。构建失败时先看是哪一阶段；默认启动脚本的输出经过收敛，避免转储环境和认证信息。需要重新构建本体、更换运行端、证书或网关配置时，先停专用 Higress，再操作目标，随后重新核对身份与标记阶段。不要直接重建或替换网关仍指向的 runtime。

```sh
./run.sh stop higress
./run.sh stop
./run.sh status
```

`stop` 先停 WeKnora，再停 Higress、最后停本体。仅接受本实例归属的容器，不删卷、账号或专用配置。再次启动沿用原私有目录及卷。长期结束时，通过治理端撤销临时客户端、通过 WeKnora 停用测试登记，再按实际留存需求处理私有文件。

## 4. 明天核定 HTTPS 后再逐项接通

1. **入口与证书。** 由环境负责人给出专用 HTTPS 完整地址和服务端证书链，确认只通往这一本机隔离本体。WeKnora 进程必须能按现有出站、DNS 和系统信任规则访问它。容器名、回环 HTTP、同网或宿主机的 curl 均不能证明这一点。若没有这样的路径，继续保留“容器已启动，三方待验”，不新增代理、隧道、证书信任或白名单。
2. **无密验证。** 在专用目录放入 `gateway.crt` 与 0600 的 `gateway.key`，先 `stop higress`，再 `start higress --tls`。此模式仅加载证书并配置原生 Envoy TLS 监听，不修改客户端信任。使用当前 WeKnora 进程访问已核准的 HTTPS 入口，登记或测试时只用无密标记 `Authorization: Bearer zwfw-public-marker-only`。通过原生测试确认 TLS 与 MCP 协商；用独立测试客户端核 `initialize → notifications/initialized → tools/list` 和两项 `tools/call`。预期目录只有表中两项，标记上游被 ai-cmp 拒绝（401），错误入站标记在网关被拒（403）。按同一请求核网关上游地址及本体记录，核实际日志中没有认证头或认证值，配置只挂给专用网关、无管理监听及 Docker socket。必要证据不齐时保持标记模式。
3. **真实测试凭据。** 上述证据齐全后，通过专用 ai-cmp 正式管理界面签发只授权 `c4-scene` 的临时 `RUNTIME_CLIENT`，并为网关生成独立的随机入站令牌。在本机专用目录准备 `verified.json` 和 `gateway-access.json`（均 0600）。格式见本目录的两个 example；样例中留空的字段和 false 均为未核验状态。把当前 `route.json` 的 `target` 和 `certificateSha256` 原样对应到核验记录，填写实际 HTTPS 地址、发布版和人工核对结果。脚本比对目标及证书，并在内存中构造上游 Basic；仅专用私有配置含真实值。不要将私有文件复制回工程。随后 `stop higress`、`start higress --live`。启动器不替用户登记外部地址，配置文件本身也不证明真实连通。
4. **固定参数再到自然问答。** 用授权固定输入，在运行端 REST 和网关分别核实同一办理点和发布版。将同一个 HTTPS MCP 服务绑定到隔离空间的只读 Agent，保留测试模型。在全新会话自然提问，不在提示词中放材料答案。核实 Agent 自主先定位事项，再用此次返回的办理点查询材料；按来源、区划、发布版、材料名称、形式、份数、实际调用顺序和两端 trace 逐项对照。暂停专用上游的故障用例需保持容器身份与地址可恢复，核回答暂时查不到、未补造材料、未回退 Mock；恢复后须有新查询和新 trace。若 runtime 重建、IP 变化或路由失配，先停止网关，重新核对后再发有凭据请求。
5. **现有群众页面。** 需要做页面验收时，将 `apps/zwfw-web` 的当前正式构建放入本实例 `guide/`，用这个实例的原生匿名通道。可在该应用目录使用 `npm run build -- --outDir "$STATE/guide-build"`（`STATE` 为上述实例目录），再用 `rsync -r --exclude 'sample*' --exclude config.js "$STATE/guide-build/" "$STATE/guide/"` 发布正式资产。静态目录与资产须可由容器 Nginx 读取，实例父目录保持 0700。只在 `guide/config.js` 配置公开的 `window.ZWFW_EMBED`，其中 `apiBaseUrl` 可取空串以用同源 `/api/v1`，另两字段为 `embedChannelId` 和 `embedPublishToken`。授权 Origin 精确为控制台页面来源，关闭附件。模型 Key、网关令牌和上游 Basic 均不能放在这里。

## 后续工作顺序

先完成上述只读全链路并交付脱敏问答证据。独立办理 Demo 另行确定最小接口清单、群众登录态、身份如何交接、谁能确认提交及合成数据范围。已有来源推送 Demo 可复用其数据交换经验；来源接收写入本体只证明入库，办理结果须由业务系统产生。之后再调整群众侧页面，优先评估由政务服务网首页链接进入。iframe 嵌入和统一认证均待另行评估。

## 离线复核

在本目录执行 `sh -n run.sh`、`python3 -B check_static.py` 和 `./run.sh start --dry-run`。静态用例用合成数据核对端口、项目与卷归属、两项工具共用上游、标记与 TLS 模式、停机保卷和 dry run 无副作用。真实 Compose 合并、镜像可运行性、受信任 HTTPS 和三方业务问答均留到现场。
