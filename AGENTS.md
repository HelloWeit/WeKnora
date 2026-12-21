# Codex 执行规则（AGENTS.md）

## 1. 执行入口

在本仓库中执行任何开发、修改、生成、重构、测试或部署相关操作前，必须先阅读：

- `openspec/product.md`
- `openspec/design.md`
- `openspec/technical.md`
- `agent.md`
- `.Codex/AGENTS.md`

本项目采用 Spec 驱动开发。不得脱离 Spec 直接实现需求。

---

## 2. 核心规则

1. `product.md` 是业务事实来源。
2. `design.md` 是页面结构、交互和状态展示事实来源。
3. `technical.md` 是技术架构、模块边界和部署事实来源。
4. `agent.md` 是 AI 执行规则来源。
5. 本文件是 Codex 的入口约束。
6. 不允许 Codex 自行扩展需求。
7. 不允许跳过 `openspec/changes/` 实现未定义能力。

---

## 3. 执行流程

每次任务按以下顺序执行：

```text
1. 阅读五件套
2. 理解用户任务
3. 判断任务是否已在基线 Spec 中定义
4. 如果已定义，按 Spec 最小化实现
5. 如果未定义，先创建或完善 openspec/changes/<change-name>/
6. 实现后执行必要验证
7. 汇报修改范围、验证结果和遗留风险
```

---

## 4. OpenSpec 变更规则

新增功能、页面、状态、数据模型、权限规则、Docker 服务、工程目录或技术依赖时，禁止直接开发。

必须先使用 OpenSpec change：

```text
/opsx:propose <change-name>
```

或命令行：

```bash
openspec new change "<change-name>"
```

然后根据 OpenSpec instructions 生成所需 artifact。

当前仓库已有 OPSX 命令：

- `/opsx:propose`
- `/opsx:apply`
- `/opsx:archive`
- `/opsx:explore`

Codex 执行 `/opsx:propose` 前，也必须先对齐五件套。

---

## 5. 当前 WeKnora 技术事实

Codex 必须按当前项目现状执行：

- 后端是 Go/Gin/Gorm，不是 Java/Spring。
- 前端是 Vue 3/TypeScript/Vite/TDesign，不是 Element Plus。
- 文档解析由 Python docreader 服务承担。
- 数据库为 PostgreSQL 或 SQLite，schema 通过 migrations 管理。
- Redis/Asynq 用于异步任务，缺失 Redis 时有同步降级。
- API 当前以 `success/data/error/message` 为主，不是统一 `{ code, message, data }`。
- 后端分层为 `handler -> service -> repository`。
- Docker Compose 当前默认服务不可被无明确 change 改写。

---

## 6. 页面规则

1. 必须严格遵循 `openspec/design.md`。
2. 不允许新增未定义页面。
3. 不允许新增未定义字段。
4. 不允许改变状态展示规则。
5. 不允许绕过权限态展示。
6. 当前基础前端风格以现有浅色控制台、左侧导航、卡片网格、设置模态、对话界面为基线。
7. 企业版 Web 的新视觉和新布局必须通过独立 OpenSpec change 定义。

---

## 7. 后端规则

1. 必须遵循 `openspec/technical.md`。
2. 不允许 handler 直接访问数据库。
3. 不允许绕过 service 做业务状态流转。
4. 不允许绕过 RBAC 和资源归属校验。
5. 不允许直接修改数据库结构；必须通过 migration。
6. 不允许改变现有接口响应结构，除非 change 明确要求。
7. 不允许泄露敏感凭据。

---

## 8. Docker、独立前端与政务服务（`feat/zwfw`）规则

当前总体方向：在不影响 WeKnora 开源主线（`origin/main`）持续合入的前提下，通过独立外挂资产包与独立前端服务复用现有 WeKnora v0.9.1 后端能力（当前政务主线为 `feat/zwfw`，路线图见 `openspec/changes/zwfw-roadmap.md`，不考虑其他历史分支）。

相关任务必须遵守：

- 不修改原 `frontend/` 业务逻辑与 `config/builtin_agents.yaml`，除非 change 明确允许。
- 默认不修改 `internal/` 后端业务逻辑（如确有实测确认的通用微缺口，须单开 change 并保持无政务硬编码的极小钩子）。
- 不修改数据库 schema。
- 不改变现有 `docker-compose.yml` 默认启动行为；新增政务配置/前端优先通过独立 `docker-compose.zwfw.yml`（override）或可选 Docker profile 启动。
- 政务定制资产隔离在 `extensions/zwfw/`、`apps/zwfw-web/` 与 `openspec/changes/zwfw-*/`，便于后续定期 `git merge origin/main`。
- 新增独立前端必须复用现有 Embed Channel / `/api/v1`、认证、租户、RBAC、知识库、会话、`ask_user`、MCP 审批与 `StructuredContent` 能力，不得绕过 Agent 直连外部 MCP。
- 在具体 change 验收归档前，不将尚未实现的能力反写为基础五件套中的既成事实。

---

## 9. 不确定时

如果出现以下情况，Codex 必须暂停直接实现：

- Spec 与用户指令冲突。
- 当前需求不在五件套中。
- 需要新增 Docker 服务或工程目录。
- 需要新增数据库字段或迁移。
- 需要修改 API 返回结构。
- 需要改变权限模型。
- 需要改变页面信息架构。

处理方式：

1. 明确指出缺失或冲突。
2. 建议进入 `openspec/changes/`。
3. 等待用户确认或先生成 proposal。

禁止自行假设。

---

## 10. 验证与汇报

完成任务后必须汇报：

- 修改了哪些文件。
- 是否属于现有基线或哪个 change。
- 执行了哪些验证。
- 未执行验证的原因。
- 是否影响原开源前端、后端、数据库或 Docker 默认启动。

---

## 11. 一句话原则

```text
先读 Spec，再进 change，再实现，最后验证。
```

