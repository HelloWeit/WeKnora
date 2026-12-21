# 政务服务匿名导办

这是独立的 Vue 导办应用。群众只通过原生 Embed 与只读 Agent 对话，浏览器不持有平台管理或上游服务凭据。办理条件、材料、入口、发布版和出处均来自本体工具结果。

## 在本机查看固定样例

从仓库根目录进入 `apps/zwfw-web`。如果本机已有项目内旧示例的完整依赖，首次可在 Mac 上复用其已安装的版本。

```sh
cd apps/zwfw-web
test -d node_modules || cp -cR ../../examples/government-service-demo-web/node_modules ./node_modules
npm run typecheck
npm test
npm run build
npm run preview -- --port 18746 --strictPort
```

在其他开发机上也可按 `package.json` 独立运行 `npm install --no-package-lock`。固定样例入口为 [本机样例页](http://127.0.0.1:18746/sample.html)。页面右上角可切换医疗材料、办理区划澄清、暂停、上游故障等情况。样例只在显式样例入口加载，使用合成数据和示例网办地址，不连接模型、网关或本体。选「办理地区澄清」后，点「残疾人服务一件事」发起问题并选择测试区划。

## 原生匿名 Embed

已获准的隔离环境须支持原生短期令牌交换及会话签名。由有权限的 F1 维护人员为只读导办 Agent 准备专用 Embed 通道，限定页面的实际 Origin，关闭附件上传。开发模式可在 `public/config.example.js` 的本地副本 `public/config.js` 中填入 API 地址、通道 ID 和发布令牌。生产构建不复制公共配置目录。预览或部署时，由获准的静态宿主在页面同目录单独提供 `config.js`。不要在模板、源码和分发包中写入有效令牌。

[本机匿名入口](http://127.0.0.1:18746/) 使用发布令牌交换短期令牌，经签名会话调用 Agent SSE 和历史接口。群众可选择办理地区、核对事实并跳转已发布的办理入口。匿名端没有申报表、附件、办理动作或个人进度。会话签名和短期令牌仅在当前标签页保存。

## F4 离线验收与静态交付

生产入口默认显示通用办事引导。通道可在独立的运行时配置中提供推荐问题和快捷查询。

从应用目录运行以下命令。测试使用本地依赖，浏览器脚本自动启动回环替身并在独立 Chrome 临时配置中运行。

```sh
npm test
npm run typecheck
npm run build -- --outDir .artifacts/zwfw-web-f4
node tests/f3-browser.mjs .artifacts/zwfw-web-f4 .artifacts/f4-browser-evidence
```

浏览器脚本可通过 `CHROME_BIN` 指定 Chrome。验收记录和交付说明见 [F4 测试报告](test-report.md)。早期 F1 浏览器脚本供查阅对应阶段的验收基线。
