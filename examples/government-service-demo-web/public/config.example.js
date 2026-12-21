// 运行时配置示例（占位符，不含真实凭据）。
//
// 部署方式：复制为 public/config.js（该文件已被 .gitignore 忽略，不会提交真实值），
// 或在容器化部署时用真实文件挂载覆盖 /config.js。index.html 会在应用启动前加载它。
//
// 本地开发也可以不使用这个文件，改用 .env.local（见 .env.example）——
// src/config/runtimeConfig.ts 会优先读 window.__WEKNORA_DEMO_CONFIG__，
// 其次读 Vite 的 import.meta.env，两者都缺失时页面会展示配置错误提示（不会静默回退到任何登录/凭据输入 UI）。
window.__WEKNORA_DEMO_CONFIG__ = {
  // WeKnora 部署的 API Base URL（不带尾部斜杠）
  apiBaseUrl: 'https://your-weknora-host.example.com',

  // 管理员在 WeKnora 后台为"住房公积金智能办（演示版）"智能体创建的 Embed Channel
  embedChannelId: 'REPLACE_WITH_EMBED_CHANNEL_ID',

  // Embed Channel 的 publish token（长效令牌，仅用于 /exchange 换取短期 session_token）。
  // 真实值不要提交到 Git、不要写进日志。可在 WeKnora 后台随时轮换。
  embedPublishToken: 'REPLACE_WITH_EMBED_PUBLISH_TOKEN',

  // 西安/咸阳/榆林三地政策文档所在的单一知识库 ID，仅作为聊天请求
  // mentioned_items[].kb_id 的值使用（不会被当作 knowledge_base_ids 传递，
  // Embed 层会强制忽略该字段）。
  knowledgeBaseId: 'REPLACE_WITH_KNOWLEDGE_BASE_ID',

  // 地区标签 ID 映射（在 WeKnora 知识库标签管理里查看）
  regionTagIds: {
    xian: 'REPLACE_WITH_XIAN_TAG_ID',
    xianyang: 'REPLACE_WITH_XIANYANG_TAG_ID',
    yulin: 'REPLACE_WITH_YULIN_TAG_ID',
  },
}
