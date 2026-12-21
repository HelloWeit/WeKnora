# WeKnora 政务演示 MCP（技术探针）

「一句话政务办事」MVP 的**技术探针**（spike），用来验证一个假设：一个返回**版本化结构化 JSON**（而非纯文本）的外部 MCP 工具结果，能否不改动 WeKnora `internal/` 代码，就走完 **Agent 调用 → SSE 实时推送 → 人工审批 → `agent_steps` 落库 → 刷新恢复**整条链路。

**全部数据均为模拟演示数据，不接入任何真实政务系统、不查询任何真实个人信息。**

提供 3 个演示工具：

| 工具 | 作用 |
| --- | --- |
| `match_government_matter` | 按用户自然语言 + 地区匹配演示事项（仅内置「西安市住房公积金租房提取」），返回 `matter_confirmation` 卡片 |
| `check_application_materials` | 按固定材料包（`complete`/`incomplete`）返回确定性材料核验结果，不做真实文件解析，返回 `material_check` 卡片 |
| `submit_demo_application` | 模拟提交申请，返回 `DEMO-` 前缀受理编号与 `application_status` 卡片（**适合开启人工审批**） |

三个工具都返回 `weknora.gov-demo/v1` 协议的 JSON（字段：`schema`/`demo`/`summary`/`card.id/type/title/status/fields/actions`），并以 MCP `text` content item 承载。

`check_application_materials(matter_code, material_package)` 的 `material_package` 仅接受两个固定演示值：

| `material_package` | 结果 |
| --- | --- |
| `complete` | 「本人身份证件」「房屋租赁合同」「租金缴纳证明」「无房证明」四项材料均 `passed`，`overall_status = passed`，`card.status = passed`，可执行 `submit_review` 动作 |
| `incomplete` | 「租金缴纳证明」`missing`，「无房证明」`failed`（附异常原因「申请人信息与申报信息不一致」），其余两项 `passed`，`overall_status = needs_supplement`，`card.status = needs_supplement`，提供单一恢复动作 `resubmit_complete`（「提交完整材料包并重新核验」），**不生成** `application_id`/`receipt_no`，也不触发 `submit_demo_application` |
| 其他任意值 | `overall_status = invalid_package`，`summary` 明确说明仅支持 `complete`/`incomplete` |

`matter_code` 当前仅支持 `GJJ_RENT_WITHDRAWAL`；传入其他事项编码会返回 `overall_status = unsupported_matter`，说明当前演示暂未开放该事项的材料核验。

## 1. 启动

```bash
cd examples/government-service-mcp
chmod +x start.sh
./start.sh
```

`start.sh` 会自动创建 `.venv` 并安装依赖。默认监听 `http://127.0.0.1:8011/mcp`，鉴权令牌 `weknora-gov-demo-token`。

可配置的环境变量：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `MCP_SERVER_AUTH_TOKEN` | `weknora-gov-demo-token` | Bearer 令牌；**以 HTTP/SSE 传输启动时必须设置**，为空则启动失败退出 |
| `MCP_HOST` | `127.0.0.1` | 监听地址 |
| `MCP_PORT` | `8011` | 监听端口 |
| `MCP_TRANSPORT` | `http` | `http`（Streamable HTTP）或 `sse` |

自定义示例：

```bash
export MCP_SERVER_AUTH_TOKEN=my-secret
export MCP_PORT=9011
./start.sh
```

## 2. 自检

另开终端：

```bash
cd examples/government-service-mcp
source .venv/bin/activate
python test_tools.py
```

`test_tools.py` 会列出工具，并分别调用命中/未命中的 `match_government_matter`、完整/异常/未知材料包及非法事项编码的 `check_application_materials`、以及 `submit_demo_application`，断言 MCP 响应的 `content` 数组里存在 `type == "text"` 的 item、其 JSON 含完整 `schema/demo/summary/card.*`、受理编号匹配 `DEMO-GJJ-\d{8}-\d{3}`、材料核验结果的 `materials`/`overall_status`/`card.actions` 与预期一致。最后打印 PASS/FAIL 汇总（退出码 0 表示全部通过）。

若服务不在默认地址，用环境变量覆盖：

```bash
GOV_MCP_URL=http://127.0.0.1:9011/mcp MCP_SERVER_AUTH_TOKEN=my-secret python test_tools.py
```

## 3. 接入 WeKnora

1. 打开 **设置 → MCP 服务 → 新建**
2. 填写：

| 字段 | 值 |
| --- | --- |
| 名称 | `政务演示 MCP` |
| 传输 | **HTTP Streamable** |
| URL | `http://127.0.0.1:8011/mcp` |
| 认证 | **Bearer** |
| 令牌 | `weknora-gov-demo-token`（与 `MCP_SERVER_AUTH_TOKEN` 一致） |

3. 保存后点 **测试连接**，应发现 3 个工具：`match_government_matter`、`check_application_materials`、`submit_demo_application`。

## 4. 配置演示智能体

1. 打开 **智能体**，新建一个演示智能体（或复用已有的）。
2. 在工具/MCP 配置里勾选上一步新建的 **政务演示 MCP**（或直接选中它的全部工具）。
3. 建议在智能体提示词里说明：先用 `match_government_matter` 匹配事项，用户确认办理后调用 `check_application_materials` 核验材料，材料通过（`overall_status = passed`）后再调用 `submit_demo_application`；若材料核验返回 `needs_supplement`，应提示用户补充材料，不得直接提交。
4. 保存后在对话页选择该智能体。

## 5. 对 `submit_demo_application` 开启人工审批

这是 WeKnora **已有的**工具人工审批能力（`PUT /mcp-services/:id/tool-approvals/:tool_name`），本示例不新增、也不修改审批机制，只是把它用起来——与 `examples/mcp-demo` 里 `send_demo_alert` 的操作路径完全一致。

在 **设置 → MCP 服务** 中展开「政务演示 MCP」的工具列表，把 `submit_demo_application` 的**人工审批**开关打开。开启后，Agent 每次想调用该工具，都会先在对话中弹出审批卡片，等待用户批准或拒绝。

`match_government_matter` 和 `check_application_materials` 都只做只读匹配/核验，无需审批。

## 6. 演示对话脚本

在对话页对配置好的智能体依次操作：

1. 发送：**「我在西安租房，想把公积金取出来。」**
   → Agent 调用 `match_government_matter`，对话中实时出现结构化结果：`matter_code = GJJ_RENT_WITHDRAWAL`、`matter_name = 住房公积金租房提取`、`region = 西安市`、`confidence = 高`，以及 `card.type = matter_confirmation` / `card.status = matched` 的卡片数据。
   （可在此刷新页面，确认历史消息里该结果的 `schema/demo/summary/card.*` 完整恢复。）

2. 发送：**「我材料齐全，帮我核验一下。」**（或让智能体自行决定用哪个材料包演示）
   → Agent 调用 `check_application_materials(matter_code="GJJ_RENT_WITHDRAWAL", material_package="complete")`，对话中出现 `material_check` 卡片：「本人身份证件」「房屋租赁合同」「租金缴纳证明」「无房证明」四项均为通过，`overall_status = passed`，`card.status = passed`，提供「提交审核」（`submit_review`）动作。
   → 也可以改用 `material_package="incomplete"` 演示异常分支：卡片显示「租金缴纳证明」缺失、「无房证明」不通过（异常原因「申请人信息与申报信息不一致」），`overall_status = needs_supplement`，`card.status = needs_supplement`，提供单一恢复动作「提交完整材料包并重新核验」（`resubmit_complete`），点击后直接以完整材料包重新发起核验，且**不包含** `application_id`/`receipt_no`——这一步不会、也不应触发下一步的提交。
   → 可在此刷新页面，确认历史消息里该结果的 `schema/demo/summary/materials/overall_status/card.*` 完整恢复。

3. 材料核验通过后，发送：**「确认办理，帮我提交。」**
   → Agent 请求调用 `submit_demo_application`，对话中出现 WeKnora 的**工具审批卡片**。

4. **先演示拒绝**：点击审批卡片上的「拒绝」。
   → 工具**不会执行**，Mock MCP 进程收不到任何调用，因此不产生 `application_id` 和 `receipt_no`。对话中看到的「已拒绝 / 未提交」反馈**全部来自 WeKnora 现有审批链路**，不是本 MCP Server 返回的内容——本示例代码里没有任何「拒绝」分支。

5. **再演示批准**：再次要求提交，这次点击「批准」。
   → 工具执行并返回 `status = accepted`、`receipt_no`（形如 `DEMO-GJJ-20260818-001`）、`DEMO-DRAFT-` 前缀的 `application_id`，以及 `card.type = application_status` 的卡片；摘要中带「仅为模拟演示，未向真实政务系统提交」。
   → 再次刷新页面，确认该结果同样能从历史消息完整恢复。

> 受理编号序号是**进程内自增计数器**，从 `001` 开始，每次成功调用 +1，重启 Mock MCP 后归零，不做持久化。

## 7. 网络可达性

- **WeKnora 与 Mock MCP 都在本机直接运行**：URL 用 `http://127.0.0.1:8011/mcp` 即可。
- **WeKnora 跑在 Docker、Mock MCP 跑在宿主机**：容器内的 `127.0.0.1` 指向容器自身，连不到宿主机进程。此时需要：
  - URL 改为 `http://host.docker.internal:8011/mcp`（macOS / Windows Docker Desktop 默认支持；Linux 需在 compose 中为服务加 `extra_hosts: ["host.docker.internal:host-gateway"]`）；
  - 并且把 Mock MCP 的监听地址放开到容器可达的网卡，例如 `MCP_HOST=0.0.0.0 ./start.sh`——**仅在受信任的本地开发网络里这么做**。

## 8. 注意事项

- WeKnora UI **不支持 stdio** 传输；必须用 **HTTP Streamable** 或 **SSE**。
- Demo 默认只绑定 `127.0.0.1`，**不要暴露到公网**。
- 本服务的全部数据都是 **DEMO 模拟数据**：单一硬编码事项、`DEMO-` 前缀编号、`demo: true` 标记，不含任何真实姓名/身份证号/手机号，也**不会**向任何真实政务系统提交数据。请勿在 `applicant_alias` 等参数里传入真实个人信息。
- 回滚方式：停止 Mock MCP 进程，并在 **设置 → MCP 服务** 里删除该服务注册即可，不留后端状态残留。

## 9. SSE 模式（可选）

```bash
MCP_TRANSPORT=sse MCP_PORT=8012 ./start.sh
```

WeKnora 里传输选 **SSE**，URL 填 `http://127.0.0.1:8012/sse`。
