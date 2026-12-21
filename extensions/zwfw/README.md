# 政务本体只读导办 · W1

一个已登录的 WeKnora 智能推理 Agent 只选一个 MCP 服务。服务从固定合成来源返回已发布状态、材料、渠道和对象关系。群众不指定来源或凭据。六个工具均声明只读，办理点的动作仅用于说明。所有区划、材料、动作和入口均为测试用数据，示例链接使用 `example.invalid`。

## 运行本地 Mock

在仓库根目录运行。使用 Python 3.9 或更新版本及标准库。临时目录保存发布选择、创建回执及脱敏证据。下面的环境变量仅属于本次测试终端。

```sh
export W1_RUN_DIR="$(mktemp -d)"
export W1_MOCK_BEARER="$(openssl rand -hex 24)"
printf 'A\n' > "$W1_RUN_DIR/state"
python3 -B extensions/zwfw/mock/server.py --port 18743 \
  --state-file "$W1_RUN_DIR/state" --evidence "$W1_RUN_DIR/mock.jsonl" &
W1_MOCK_PID=$!
```

默认地址为 `http://127.0.0.1:18743/mcp`。原生 WeKnora 只向既有 SSRF 放行列表追加 `127.0.0.1`。Mac Docker Desktop 中的现有 WeKnora 可使用 `host.docker.internal` 和独立的 `docker-compose.zwfw.yml`。可先运行 `docker compose -f docker-compose.yml -f docker-compose.zwfw.yml config --quiet`。配置合并可离线检查，容器访问宿主机的网络路径需在使用环境验证。

Mock 支持 Streamable HTTP 初始化、工具发现及六项查询。每次 `tools/call` 读取一次服务端状态，生成一个 trace，按实际状态返回 `structuredContent` 与等价的 JSON 文本。状态可选 `A`、`B`、`suspended`、`unavailable`。在发送下一问前可执行 `printf 'B\n' > "$W1_RUN_DIR/state"`。没有远程切换接口。脱敏日志只保留已知测试值，忽略自由输入和请求头。

## 配置测试租户

先在自己的隔离租户“模型管理”中选择支持工具调用的对话模型，记下模型 ID。明确目标租户 ID。给当前终端提供 `W1_JWT` 或 `W1_API_KEY` 之一，来源为本次测试租户。JWT 管理 MCP 需 Admin+，创建 Agent 需 Contributor+。租户 Key 分别需要 `manage_mcp_services` 和 `manage_agents`，只授 `chat` 不能初始化。

```sh
python3 -B extensions/zwfw/scripts/initialize.py \
  --base-url "$W1_BASE_URL" --tenant-id "$W1_TENANT_ID" --model-id "$W1_MODEL_ID" \
  --mcp-url http://127.0.0.1:18743/mcp --receipt "$W1_RUN_DIR/receipt.json"
```

在相同租户、参数、回执路径下再次运行，检查两个 ID 与 `reused`。初始化只在确认缺失时 POST，用既有 GET 取对象和实际工具目录。回执保存 ID、非敏感配置摘要及未确认的创建状态。遇到用户改过的配置、同名归属不明或创建响应丢失，脚本报告冲突并保留对象。此时维护人员可在控制台核对已有资源。不要删除回执后重放创建。在目标租户的空白夹具上验证连续初始化，未验证多台维护端同时发起首次创建。

默认不绑定知识库，单源材料验收可直接进行。需要政策原文检索时，给目标知识库配置可用的 Embedding 模型并确认原文已完成解析，给此自定义 Agent 同时提供本租户的 `--kb-id`（可重复）和可用的 `--rerank-model-id`。本次仅开关键词索引也在入库时要求 Embedding；使用 `search_knowledge` 的自定义 Agent 要求 Rerank。Skill 正文在 `skills/zwfw-ontology-guide/SKILL.md`。如维护人员已在现有沙箱配置安装这份 Skill，使用有权读取 Skill 的维护员 JWT 和 `--skill-sandbox-config-id` 绑定。没有沙箱时，提示词已包含独立运行所需的导办规则，W1 不自动安装沙箱。

## 从登录控制台验收

切换到测试租户，点击“新对话”，选择“政务本体只读导办”。保持同一模型、Agent、工具目录、来源、区划与知识库设置。夹具答案只存于评测文件。A、B 各用一个全新会话发送 `eval/cases.json` 中相同的材料问题。记录各自的会话 ID。只看到连接成功或工具列表时不能判定答复通过。

```sh
python3 -B extensions/zwfw/eval/verify_chat.py \
  --base-url "$W1_BASE_URL" --tenant-id "$W1_TENANT_ID" \
  --session-a "$W1_SESSION_A" --session-b "$W1_SESSION_B" \
  --log "$W1_RUN_DIR/mock.jsonl" --output "$W1_RUN_DIR/answers.json"
```

核对器以会话所有者的 `W1_JWT` 只读调用 `GET /api/v1/messages/:session_id/load`。逐轮比对实际调用 ID、Mock trace、候选 ID、材料、份数、版本、来源及最终答案，缺一项即失败。再按 `cases.json` 核无候选、上游失败、暂停、多区划、指定渠道与动作说明、无绑定、子图和旧政策冲突。政策冲突要保留实际知识库原文出处。检查全过程未索要申报信息或执行办理动作。

默认发现基准在选定模型后进行。在报告中固定模型、提示词和目录版本，注明目录缓存起点与冷/热状态。选材料查询、详情、入口、关系、区划澄清五类，每类两次独立新会话，共十轮。逐轮记提交时间、首个成功业务 `tool_result` 的接收时间、发现次数、预期工具、实调工具、漏调及原因。用 SSE 工具调用 ID 和返回 trace 对上 Mock 记录。没有成功结果时记缺失及错误，不能填零耗时。模型选择、网络错误和预期澄清另列。只在重复出现可归因于默认发现的缺口时评估 W2。

## 独立复跑

```sh
python3 -B extensions/zwfw/eval/protocol.py --output "$W1_RUN_DIR/protocol.json"
W1_CLIENT_CHECK=1 go test -tags sqlite_fts5 -count=1 -v ./extensions/zwfw/eval/client
python3 -B extensions/zwfw/eval/tenant_api.py \
  --base-url "$W1_BASE_URL" --mcp-url http://127.0.0.1:18743/mcp \
  --run-dir "$W1_RUN_DIR/tenant-api"
openspec validate zwfw-ontology-agent-pack --strict
```

协议用例和原版 Go Client 用例各启动一个独立、短时的回环 Mock。`tenant_api.py` 仅用于启用 RBAC 的本地一次性测试实例，通过正常 API 创建合成测试用户与两个隔离租户，验证角色、受限 Key、幂等和用户改动保留。只向结果文件写 HTTP 状态、测试资源 ID、数量及断言。仅管理 API 测试可让模型 ID 为空。测试结束可用 `kill "$W1_MOCK_PID"` 停止自己启动的 Mock。

正式 Higress 入口、上游 Basic、固定 `X-Ontology-Source-Id`、REST 的 `ApiResponse.data` 转换及真实本体发布版本均需日后单独联调。本阶段不需要业务 Demo 或办理工具。


## 核对本次已完成的会话

本次结果保留在 `eval/evidence/console-cases.json`，含失败样本。主体为 W1-owner（空间 ID 2），已有 Agent 使用 glm-5.2。复核时使用该空间合成会话所有者本地提供的 `W1_JWT`，不会发送新的模型请求。下面以原仓库根目录（或包含 `extensions/` 的补丁临时副本）为当前目录，并使用原运行目录的本机 Mock 日志。

```sh
python3 -B extensions/zwfw/eval/verify_chat.py \
  --base-url http://127.0.0.1:18744 --tenant-id 2 \
  --session-a ba1b8e6d-3336-408a-ad23-5adb2b3f7bbd \
  --session-b 4d406900-413b-47ef-bcd7-3c919b03c128 \
  --log "$W1_RUN_DIR/mock.jsonl" --output "$W1_RUN_DIR/rechecked-answers.json"
python3 -B extensions/zwfw/eval/verify_run.py \
  --base-url http://127.0.0.1:18744 --tenant-id 2 --log "$W1_RUN_DIR/mock.jsonl"
```

第二条命令逐会话读取已保存的模型 ID、Agent ID、问题、最终回答和原生工具调用，与原始 Mock 日志按实际 trace 核对。结果同时保留初始 A/B 失败，以及十轮基准内一次渠道查询漏调。要重采发现基准，按证据中的 `plan.samples`，在 A 版夹具和相同的已登录 Agent 下发送十个新会话。用现有问答入口的 SSE 记录提交到首个成功业务结果的时差并关联 trace。真实 Higress＋本体联调仍单独验证。

## 核对区划与关系修正

下列只读命令使用同一测试会话所有者的 `W1_JWT` 和原 Mock 日志，复核过程不向模型发问。会话中的业务参数和原始回包、未抵达 Mock 的失败尝试、有向列表原句均保留在 `eval/evidence/console-regressions.json`。三个提示词版本共 20 个新会话，45 条独立业务 trace。另有首批原始失败证据和校验摘要。

```sh
python3 -B extensions/zwfw/eval/verify_run.py \
  --base-url http://127.0.0.1:18744 --tenant-id 2 --log "$W1_RUN_DIR/mock.jsonl" \
  --evidence extensions/zwfw/eval/evidence/console-regressions.json
python3 -B extensions/zwfw/eval/verify_chat.py \
  --base-url http://127.0.0.1:18744 --tenant-id 2 --log "$W1_RUN_DIR/mock.jsonl" \
  --session-a 6ca553c7-2a14-438c-9286-00ac70732a69 \
  --session-b b435252c-5e25-4225-bebd-e1f702629366 --output "$W1_RUN_DIR/rechecked-materials-final.json"
```

要重新采样，从原生登录控制台的“新对话”逐字发送证据中 `revision=final` 的问题。微信与图谱两题各发两次，以候选区划和办理点 ID 对应本次入口或图谱回包；逐行按 `from → to` 对照有向关系。指定未覆盖区名的用例应限定当前发布范围，有两个适用候选且群众未选区时才提问。材料 A/B 使用相同的模型、Agent 与服务，仅服务端切换夹具，完成后恢复 A。政策 RAG 为可选，本轮未验证。
