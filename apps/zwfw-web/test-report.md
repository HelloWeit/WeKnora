# F4 群众导办前端离线验收

2026-12-10 18:39 CST · OpenSpec `zwfw-web-guide-simplify`

## 实现范围

| 文件 | 结果 |
| --- | --- |
| `src/guide/facts.ts` | 1,444 → 265 行，删除入口意图猜测、正文删句与从正文反推按钮的逻辑。工具回执驱动办理点、条件、材料、窗口和入口。 |
| `src/guide/receipts.ts`、`src/guide/graph.ts`、`src/guide/shape.ts` | 核对结构化对象、区划、版本和出处，解析 `get_guide_overview` 的条件、入口、窗口及带有效结果的情形树，兼容旧六个只读工具。 |
| `src/guide/transcript.ts`、`src/guide/store.ts`、`src/api/embed.ts` | 会话回放由 363 行简化为 207 行，保留签名会话、原话透传、原生澄清、SSE 分步进度和新对话。 |
| `src/guide/publicText.ts`、`src/ui/markdown.ts`、`src/ui/*.vue`、`src/ui/style.css` | 安全显示自然语言正文，剥离旧 `<guide_reply>` 外壳，掩码内部哈希、字段和裸链接。权威卡片标明发布版本和依据，候选与情形卡出现时可继续打字。 |
| `src/guide/sample.ts`、`src/sample.ts`、`public/config.example.js` | 保留独立样例；生产入口默认显示通用欢迎引导，推荐与快捷问题由通道配置注入。 |

## 验证与证据

| 检查 | 结果 |
| --- | --- |
| `npm test` | 7 个测试文件、79 个离线单测全部通过。 |
| `npm run typecheck` | 通过。 |
| `npm run build -- --outDir .artifacts/zwfw-web-f4` | Vite 6.4.3 生产构建通过，共 6 个文件，包含生产入口与独立样例入口。 |
| `openspec validate zwfw-web-guide-simplify --strict` | `valid`。 |
| `node tests/f3-browser.mjs .artifacts/zwfw-web-f4 .artifacts/f4-browser-evidence` | Chrome/158.0.8127.108，24 项回环验收通过，覆盖 1440 / 900 / 390 px、原文透传、正文与权威卡片、键盘操作、勾选和复制、折叠依据、刷新和新对话。 |

浏览器证据见 [检查结果与脱敏请求记录](.artifacts/f4-browser-evidence/browser.json) 和 [正文截图](.artifacts/f4-browser-evidence/1440-answer.png)。四张补充截图与检查结果放在同一目录。

## 静态交付

[静态构建包](.artifacts/zwfw-web-f4.tar.gz) · 92,233 B

SHA-256 `cf29b41cdb61a07692f831e152d2a57c4db6552bdbf3fef025cfb9984a801461` · [校验文件](.artifacts/zwfw-web-f4.tar.gz.sha256)

归档已通过 SHA-256 校验，内容为以下生产构建文件。部署时由静态宿主单独提供 `config.js`。

- `assets/guide-D3lcvJQS.js` · 8,348 B
- `assets/sample-DFZ4qpiL.js` · 11,376 B
- `assets/style-BmcZqaDR.js` · 235,980 B
- `assets/style-IO8AqAZ6.css` · 59,600 B
- `index.html` · 538 B
- `sample.html` · 544 B

## 联调交接

本次验收采用合成 MCP 回执和本机回环 Embed 替身。5 号的 R2、W4、F4 串行合流与口语盲测由联调负责人接续。报告和候选包均放在用户指定的 `apps/zwfw-web/**` 内。
