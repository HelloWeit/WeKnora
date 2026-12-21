// government-service-demo-web-polish tasks.md 5.6：<kb .../> 清理单元测试。
//
// 仓库里没有找到一条带真实属性值的字面抓包字符串——
// government-service-demo-web/test-report.md §2.2(b)/§5.4 与 design.md D7 都只
// 记录了带 "..." 占位符的格式描述（`<kb doc="..." chunk_id="..." kb_id="..." />`），
// 没有逐字保留过实际 doc/chunk_id/kb_id 的值。这里按该文档格式手工构造一条贴近
// 真实抓包结构的样例（字段名、属性顺序、自闭合写法均与记录一致），但明确这不是
// 从 test-report.md 里逐字复制出来的字面量。

import { describe, expect, it } from 'vitest'
import { stripKbReferenceMarkers } from '../sanitizeAssistantText'

describe('stripKbReferenceMarkers', () => {
  it('移除 test-report.md 记录格式的 <kb doc="..." chunk_id="..." kb_id="..." /> 标记', () => {
    const input =
      '西安市住房公积金租房提取需要提供以下材料 <kb doc="西安市住房公积金提取政策" chunk_id="chunk-xian-1" kb_id="72f09ffc-066b-4e5b-beb2-235064ec868a" /> 身份证件、租赁合同、租金缴纳证明、无房证明。'
    const output = stripKbReferenceMarkers(input)
    expect(output).not.toContain('<kb')
    expect(output).not.toContain('chunk_id')
    expect(output).not.toContain('kb_id')
    expect(output).toBe('西安市住房公积金租房提取需要提供以下材料 身份证件、租赁合同、租金缴纳证明、无房证明。')
  })

  it('清理后归一化多余空白，不留下连续空格', () => {
    const input = '第一段文字 <kb doc="a" chunk_id="1" kb_id="b" />   第二段文字'
    expect(stripKbReferenceMarkers(input)).toBe('第一段文字 第二段文字')
  })

  it('每行末尾的标记清理后不留下行尾空白，多处标记都能清理', () => {
    const input = '条件一 <kb doc="a" chunk_id="1" kb_id="b" />\n条件二 <kb doc="c" chunk_id="2" kb_id="d" />\n'
    expect(stripKbReferenceMarkers(input)).toBe('条件一\n条件二')
  })

  it('不包含标记的正常文本原样返回（只去除首尾空白）', () => {
    expect(stripKbReferenceMarkers('  普通回答，没有引用标记。  ')).toBe('普通回答，没有引用标记。')
  })
})
