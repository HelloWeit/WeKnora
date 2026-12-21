# 住房公积金智能办（演示版）— 独立投屏演示前端

`examples/government-service-demo-web/` 是 OpenSpec change
[`government-service-demo-web`](../../openspec/changes/government-service-demo-web/) 的独立前端实现。
Vue 3 + TypeScript + Vite + Pinia + TDesign Vue Next，**不 import
`frontend/src/**` 任何模块**，只通过 WeKnora 现有 Embed Channel 接口（token
exchange、签名 Session、Agent Chat SSE、历史消息、工具审批）匿名访问一个预先配置好
的演示智能体，不提供登录/注册/API Key 或 JWT 输入页面。

> ⚠️ 本目录尚未针对任何真实运行的 WeKnora 实例做过端到端联调（浏览器点击 →
> SSE → 卡片渲染 → 刷新恢复）。已完成并验证的是：单元测试（覆盖 D3 卡片派生、
> D7 地区匹配、D10 历史回放、D6 审批终态区分的全部关键分支）、类型检查
> （`vue-tsc --build`）、生产构建（`vite build`）。真正接入一个运行中的 WeKnora +
> Mock MCP + 演示智能体，跑一遍 `openspec/changes/government-service-demo-web/tasks.md`
> 第 9、10 组（联调场景 A/B、审批分支、投屏分辨率验收等）仍然是欠账，需要在有可达
> WeKnora 实例的环境里补齐。

## 配置

页面不提供任何凭据录入 UI。运行配置只有一个来源：`index.html` 在应用启动前加载的
`public/config.js`，写入 `window.__WEKNORA_DEMO_CONFIG__`：

```bash
cp public/config.example.js public/config.js
```

然后编辑 `public/config.js`（该文件已被 `.gitignore` 忽略，不会提交真实值）：

| 字段 | 说明 |
| --- | --- |
| `apiBaseUrl` | WeKnora 部署的 API Base URL（不带尾部斜杠） |
| `embedChannelId` | 绑定"住房公积金智能办（演示版）"智能体的 Embed Channel ID |
| `embedPublishToken` | 该 Channel 的长效 publish token，仅用于 `/exchange` 换取短期 `session_token`；可在 WeKnora 后台随时轮换，不要提交到 Git |
| `knowledgeBaseId` | 西安/咸阳/榆林三地政策文档所在的**单一**知识库 ID，只作为聊天请求 `mentioned_items[].kb_id` 的值使用（`knowledge_base_ids` 字段会被 Embed 层强制忽略，不要用它） |
| `regionTagIds.{xian,xianyang,yulin}` | 三地地区标签 ID（在 WeKnora 知识库标签管理里查看） |

缺失任一必填字段时，页面展示不含令牌内容的配置错误提示，不会静默回退到浏览器录入
凭据（`src/config/runtimeConfig.ts`，单元测试见
`src/config/__tests__/runtimeConfig.spec.ts`）。

部署前置条件（管理员在 WeKnora 后台完成，不属于本目录代码范围）：
1. 在单一知识库内为西安/咸阳/榆林三地政策文档打好地区标签。
2. 启动扩展后的 Mock MCP（`examples/government-service-mcp/`，含
   `check_application_materials` 工具——由并行的 MCP Agent 负责，若尚未完成，
   本目录代码已按 `specs/government-service-mcp-material-check/spec.md` 的契约
   实现，工具名/参数/返回结构对齐即可直接使用）。
3. 创建"住房公积金智能办（演示版）"智能体（`prompts.md` 提供系统提示词），绑定该
   知识库与三个 MCP 工具，仅对 `submit_demo_application` 开启人工审批。
4. 为该智能体创建 Embed Channel，把独立前端实际运行的 Origin
   （如 `http://localhost:5173`）加入 Channel 的 Allowed Origins——否则所有请求会
   被 `EmbedAuth` 中间件 403（`Origin` 未命中允许列表时直接拒绝，空 `Origin` 也
   拒绝）。

## 开发

```bash
npm install
npm run dev      # http://localhost:5173，需要先完成上面的「配置」步骤
```

其他命令：

```bash
npm run typecheck   # vue-tsc --build --force
npm run test         # vitest run（单元测试，见下）
npm run build        # vue-tsc --build && vite build
npm run preview      # 预览 build 产物
```

## 架构要点（对应 design.md 的决策编号）

- **D1** 目录结构：`src/{types,config,api,stores,derivation,components,views,utils}`；
  `api/` 只做"发请求 + 解析响应"薄封装，不含业务判断。
- **D2** `src/stores/session.ts` + `src/api/embedClient.ts`：exchange → 建签名
  Session；`session_token`/`session_id`/`sig` 只存 `sessionStorage`
  （`src/api/sessionPersistence.ts`），刷新页面时复用已有 Session（不是每次都新建），
  这样历史回放才能找到同一个会话。
- **D3（核心）** `src/derivation/`：三类卡片来源严格分流的纯函数派生管线。
  - `mcpProtocol.ts`：只从 `tool_result` 的 `content_items[].text` 里找
    `weknora.gov-demo/v1` JSON，不解析 `data.output` 里那句人类可读摘要文本。
  - `deriveTimeline.ts`：核心 reducer，把归一化事件序列折叠成卡片时间线 + 状态
    面板派生状态；`policy_reference` 来自 `knowledge_search`/`grep_chunks` 的
    `results`/`knowledge_results`；审批卡片只信 `tool_approval_required`/
    `tool_approval_resolved` 的结构化字段，不看 `ToolResult.Success`。
  - `normalizeSse.ts` / `normalizeHistory.ts`：分别把实时 SSE 事件流和历史消息
    归一化成同一种 `NormalizedEvent[]`，喂给同一个 `deriveTimeline`——实时更新和
    D10 刷新恢复用的是同一份派生逻辑，不是两套状态机。
  - `approvalOutcome.ts`：历史回放时从已完成轮次的 `submit_demo_application`
    工具结果反推拒绝/超时/取消，**这是一处判断调用，文件顶部有详细说明**，
    见下方"判断调用"一节。
- **D7** `src/utils/regionMatcher.ts` + `src/stores/region.ts`：地区确认的确定性
  关键词匹配（不依赖模型输出），`mentioned_items` 构造（不用裸 `tag_ids`）。
- **D9** `src/utils/cardMessageTranslation.ts`：卡片按钮 → 对话消息文本；除审批
  按钮外，所有卡片动作都走 `agent-chat` SSE，不直接调用 Mock MCP。
- **D10** 历史回放复用 D3 的同一套派生函数（见上）；pending 未解决时的降级见下。
- **D11** `src/components/panels/DemoControlPanel.vue` + `src/stores/demoControl.ts`。

## 单元测试

`npm run test` 覆盖（35 个用例，全部基于 `test-report.md` §2.2 的真实抓包字段
或 `server.py` 的真实输出结构构造 fixture，不是凭空编的 shape）：

- `src/derivation/__tests__/deriveTimeline.spec.ts`：场景 A（完整材料 → 成功受理）、
  场景 B（异常材料阻断，不生成受理编号）、审批四种终态（approved/rejected/
  timed_out/canceled）互不误判、结构化数据缺失时不渲染卡片、`policy_reference`
  的地区过滤前后对比（对应 test-report.md §2.2(a) 的真实对照实验）。
- `src/derivation/__tests__/normalizeHistory.spec.ts`：已完成轮次完整恢复
  （成功受理、明确拒绝、超时）、pending 未解决时只产出 `pending_unrecoverable`
  、不重建可操作的审批卡。
- `src/derivation/__tests__/approvalOutcome.spec.ts`：history 场景下拒绝/超时/
  取消/执行失败的分类边界。
- `src/utils/__tests__/regionMatcher.spec.ts`：spec.md 全部相关 Scenario + 
  prompts.md「配置验收」例句的正反面用例（"我在西安租房"不确认、
  "我在西安租房，想把公积金取出来"仍不确认、"我想提取西安公积金"确认西安等）。
- `src/config/__tests__/runtimeConfig.spec.ts`：配置缺失安全失败。

## 已知限制 / 判断调用（供审阅）

1. **`approvalOutcome.ts` 的历史回放启发式规则**：design.md 只给出了实时 SSE
   路径的权威判定（`tool_approval_resolved` 结构化字段），但 Embed 历史接口的
   `agent_steps` 并不单独持久化审批事件，只有 `ToolCall.Result{success,error}`。
   本实现依据 `internal/agent/approval/gate.go` 里两个固定技术字符串字面量
   （`"approval timeout"`/`"request canceled"`）区分超时/取消，其余
   `success=false` 情形归类为「拒绝」——这在当前 Mock MCP 的
   `submit_demo_application` 实现下是安全的（该工具没有会失败的分支），但如果
   未来 Mock MCP 增加真实失败分支，这条启发式需要重新评估。详见
   `src/derivation/approvalOutcome.ts` 顶部注释。
2. **地区确认的关键词匹配算法**（`src/utils/regionMatcher.ts`）：design.md 只给了
   正反例句，没给算法。已用 spec.md 全部相关 Scenario 校验，但没有穷尽所有口语
   表达——这是 design.md Risks 里明确记录的已知风险，不是本实现的缺陷。
3. **地区切换判定**：新消息只要独立命中 `matchConfirmedRegion` 就允许切换已确认
   地区（design.md D7 point 6 提到"改查/切换"表达，但没有额外要求专门的切换关键
   词）——采用与"首次确认"完全相同的判定函数，没有为切换单独维护一套关键词表。
4. **`mentioned_items` 里的 `name` 字段**：只发送 design.md D7 point 3 明确要求
   的 `{type, id, kb_id}` 三个字段，没有额外发送 `name`（其他 WeKnora 前端代码
   里 `mentioned_items` 类型允许可选 `name`，但后端解析逻辑不依赖它）。
5. **审批卡片的地区/事项/材料摘要**：来自前端本地按 `matter_code` 关联缓存的
   最近一次 `matter_confirmation`/`material_check` 卡片（`deriveTimeline.ts` 里
   `currentApprovalRegion`/`currentApprovalMatterName`/`currentMaterialSummary`），
   不是从审批事件本身取得（审批事件确实不带这些业务字段，只有技术字段）。

## 未做 / 明确排除

- 不修改 `internal/`、`frontend/src/**`、`examples/government-service-mcp/`、
  `docker-compose.yml`、任何 `openspec/**` 文件。
- 不做真实 E2E 浏览器联调（无可达的 WeKnora 实例）——`tasks.md` 第 9、10 组里
  依赖真实后端的部分仍待补齐。
- 不提供 compose override 文件（design.md D12 允许但不强制；本次未创建，
  `npm run dev` / `npm run build` + 任意静态文件服务器已可满足演示需求）。
