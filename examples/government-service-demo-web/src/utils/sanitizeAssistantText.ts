// government-service-demo-web-polish design.md D7 / spec.md「模型输出中的内部
// 引用标记不得展示给群众」：展示层清理，硬保证，不依赖模型配合。纯文本清洗，
// 不解析业务状态、不产出任何卡片或状态字段——只是把已知泄露格式从正文里去掉。
//
// 正则沿用 design.md D7 指定的确切模式：`<kb` + 任意属性 + 自闭合 `/>`
// （government-service-demo-web test-report.md §2.2(b)/§5.4 记录的真实抓包
// 现象，形如 `<kb doc="..." chunk_id="..." kb_id="..." />`）。

const KB_TAG_PATTERN = /<kb\s+[^>]*\/>/g

export function stripKbReferenceMarkers(text: string): string {
  return text
    .replace(KB_TAG_PATTERN, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
