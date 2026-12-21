import { describe, expect, it } from 'vitest'
import { factTool } from '../src/guide/facts'
import { readFact, webEntry } from '../src/guide/receipts'
import { emptyState } from '../src/guide/shape'
import { startTurn } from '../src/guide/transcript'
import { call, east, materialData, materials, overview, overviewData, receipt, search, source, toolEvent, west } from './receipts.fixture'

const huangling = { ...west, region: { name: '黄陵县', code: '610632' } }

function run(context = emptyState()) {
  const turn = startTurn(context, '我想补充点情况。', 'a')
  return {
    context, turn,
    send: (result: ReturnType<typeof call>) => toolEvent(context, turn, result),
  }
}

describe('回执来源、版本与办理地点', () => {
  it('只解析已知只读 MCP 工具的认证回执格式，兼容旧认证回执中的 JSON 文本项', () => {
    const allowed = [
      'search_handleable', 'get_scene', 'get_item', 'list_materials',
      'get_handling_entry', 'query_ontology_graph', 'get_guide_overview',
    ]
    for (const name of allowed) {
      expect(factTool(name)).toBe(name)
      expect(factTool('mcp_ontology_gov_' + name + '_0123456789abcdef')).toBe(name)
    }
    const r = run()
    const fact = receipt({ candidates: [west] }, { region: west.region.code }).structured_content
    expect(readFact({ content_items: [{ type: 'text', text: JSON.stringify(fact) }] })).toEqual(fact)
    expect(readFact({ structured_content: 'invalid', content_items: [{ type: 'text', text: JSON.stringify(fact) }] })).toBeUndefined()
    r.send(call('submit_materials', receipt(materialData())))
    expect(r.turn.cards).toEqual([])
  })

  it('没有区划的唯一候选保持待选择，自由长句中的地名不会提前确认办理点', () => {
    const r = run()
    r.send(call('search_handleable', receipt({ candidates: [west] })))
    expect(r.context.current.point).toBeUndefined()
    expect(r.turn.cards[0]).toMatchObject({ title: '请选择办理点', status: 'needs_clarification' })
    const composed = startTurn(r.context, '我在青川测试区看过，云溪测试区也能办吗？', 'b')
    expect(composed.question).toBe('我在青川测试区看过，云溪测试区也能办吗？')
    expect(r.context.current.point).toBeUndefined()
    expect(r.context.current.candidates).toHaveLength(1)
  })

  it('概览参数缺少匹配区划时保留待确认候选卡', () => {
    const r = run()
    r.send(call('search_handleable', receipt({ candidates: [west], candidateCount: 1 })))
    const { candidates } = r.context.current
    const [candidateCard] = r.turn.cards
    const published = overview()
    for (const region of [undefined, '', east.region.code]) {
      r.send(call('get_guide_overview', published.result.data, { handlingPointId: west.handlingPointId, region }))
      expect(r.context.current.point).toBeUndefined()
      expect(r.context.current.candidates).toEqual(candidates)
      expect(r.context.current.links).toEqual([])
      expect(r.context.current.places).toEqual([])
      expect(r.turn.cards).toEqual([candidateCard])
    }

    r.send(published)
    expect(r.context.current.point?.id).toBe(west.handlingPointId)
    expect(r.turn.cards[0]?.kind).toBe('overview')
    expect(r.context.current.places).toHaveLength(1)
  })

  it('只由匹配区划的唯一候选或精确选择确认办理点，不能从截断列表判定唯一', () => {
    const r = run()
    const { region } = east
    r.send(call('search_handleable', receipt({ candidates: [east], candidateCount: 2 }, { region: region.code }), { regionHint: region.code }))
    expect(r.context.current.point).toBeUndefined()
    startTurn(r.context, region.name, 'b')
    expect(r.context.current.point?.id).toBe(east.handlingPointId)
    const next = run(r.context)
    next.send(search(west))
    expect(r.context.current.point?.id).toBe(west.handlingPointId)
    expect(r.context.current.candidates).toEqual([])
  })

  it.each([
    { args: { regionHint: '黄陵' }, scope: { region: '黄陵' } },
    { args: {}, scope: { region: '黄陵' } },
    { args: {}, scope: { region: { ...huangling.region, name: '黄陵' } } },
  ])('结构化回执中的区划简称可以匹配，手输简称仍等待回执 %j', ({ args, scope }) => {
    const initial = run()
    initial.send(call('search_handleable', receipt({ candidates: [huangling] })))
    const turn = startTurn(initial.context, '黄陵', 'abbreviation')
    expect(initial.context.current.point).toBeUndefined()
    toolEvent(initial.context, turn, call(
      'search_handleable', receipt({ candidates: [huangling], candidateCount: 1 }, scope), args,
    ))
    expect(initial.context.current.point?.region).toEqual(huangling.region)
    expect(turn.cards.at(-1)).toMatchObject({ kind: 'candidates', title: '已匹配办理事项' })
  })

  it.each([
    { name: '青县', hint: '青' },
    { name: '甲乙市区', hint: '甲乙市' },
    { name: 'A青县', hint: 'A青' },
  ])('区划简称只接受至少两个汉字且不带后缀 %j', ({ name, hint }) => {
    const r = run()
    const point = { ...west, region: { ...west.region, name } }
    r.send(call('search_handleable', receipt({ candidates: [point] }), { regionHint: hint }))
    expect(r.context.current.point).toBeUndefined()
    expect(r.turn.cards.at(-1)?.status).toBe('invalid')
  })

  it('同区有两个办理点时，精确输入区划仍不能选中某一个', () => {
    const r = run()
    r.send(call('search_handleable', receipt({ candidates: [west,
      { ...west, handlingPointId: 'another-point', name: '同区另一事项' }] })))
    startTurn(r.context, west.region.code, 'b')
    expect(r.context.current.point).toBeUndefined()
    expect(r.context.current.candidates).toHaveLength(2)
  })

  it.each([
    { label: '本区划名称', status: 'no_match', args: { regionHint: west.region.name }, scope: {} },
    { label: '本区划编码', status: 'no_match', args: {}, scope: { region: west.region.code } },
    { label: '未指定区划', status: 'no_match', args: {}, scope: {} },
    { label: '空区划', status: 'no_match', args: { regionHint: ' ' }, scope: { region: {} } },
    { label: '异区划 not_found', status: 'not_found', args: { regionHint: east.region.name }, scope: {} },
  ])('$label 只追加提示并保留已有核验结果', ({ status, args, scope }) => {
    const r = run()
    r.send(overview())
    r.send(materials())
    const previous = r.context.current
    const next = run(r.context)
    next.send(call('search_handleable', receipt({ candidates: [] }, scope, { status }), args))
    expect(next.turn.cards).toMatchObject([{ kind: 'notice', status }])
    expect(r.context.current).toEqual(previous)
  })

  it.each([
    { label: '工具的异区划名称', args: { regionHint: east.region.name }, scope: {} },
    { label: '收据回显的异区划代码', args: {}, scope: { region: east.region.code } },
    { label: '旧回放的异区划对象', args: {}, scope: { region: east.region } },
  ])('$label 未命中时清掉当前办理点、材料、入口、窗口与依据', ({ args, scope }) => {
    const r = run()
    r.send(overview())
    r.send(materials())
    r.send(call('search_handleable', receipt({ candidates: [] }, scope, { status: 'no_match' }), args))
    expect(r.context.current).toEqual(emptyState().current)
    expect(r.turn.cards).toMatchObject([{ kind: 'notice', status: 'no_match' }])
  })

  it.each([
    { hint: '黄陵', keepsPoint: true },
    { hint: '西安', keepsPoint: false },
  ])('搜索简称 $hint 未命中时按原办理点区划判断', ({ hint, keepsPoint }) => {
    const r = run()
    r.send(overview(huangling))
    r.send(materials(huangling))
    const previous = r.context.current
    const next = run(r.context)
    next.send(call('search_handleable', receipt({}, { region: hint }, { status: 'no_match' })))
    expect(next.turn.cards).toMatchObject([{ kind: 'notice', status: 'no_match' }])
    expect(r.context.current).toEqual(keepsPoint ? previous : emptyState().current)
  })

  it.each([
    { title: '办理点与区划', point: east, patch: {} },
    { title: '发布版本', point: west, patch: { releaseId: 'V6' } },
    { title: '地区编码', point: { ...west, region: east.region }, patch: {} },
  ])('$title变化后清空旧材料，替换条件、入口和窗口', ({ point, patch }) => {
    const r = run()
    r.send(overview())
    r.send(materials())
    const next = run(r.context)
    next.send(overview(point, patch))
    expect(r.context.current.point?.region.code).toBe(point.region.code)
    expect(r.context.current.materials).toBeUndefined()
    expect(r.context.current.links[0].url).toBe('https://example.invalid/' + point.region.code)
    expect(r.context.current.places[0].name).toBe(point.region.name + '政务窗口')
    expect(r.context.current.provenance?.release).toBe(patch.releaseId ?? 'V5')
    expect(r.turn.cards.some(card => card.kind === 'materials')).toBe(true)
  })

  it('来源变化刷新范围，迟到的旧版材料和入口不能进入新范围', () => {
    const r = run()
    r.send(overview())
    r.send(materials())
    const next = run(r.context)
    next.send(call('get_guide_overview', receipt(overviewData(), { sourceId: 'new-source', region: west.region.code })))
    expect(r.context.current.provenance?.source).toBe('new-source')
    next.send(materials())
    expect(r.context.current.materials).toBeUndefined()
    expect(next.turn.cards.at(-1)?.status).toBe('invalid')
  })

  it.each([
    { releaseId: '' },
    { sourceRefs: [] },
    { sourceRefs: [{ sourceId: 'different', snapshotId: 'x' }] },
    { scope: { sourceId: source, region: east.region.code } },
  ])('概览缺失依据或与区划不符时不可生成卡片 %j', patch => {
    const r = run()
    r.send(overview(west, patch))
    expect(r.context.current.point).toBeUndefined()
    expect(r.context.current.links).toEqual([])
    expect(r.turn.cards).toMatchObject([{ kind: 'notice', status: 'invalid' }])
  })

  it('同一个已核验点收到有效的暂停状态后，撤销当前入口和材料', () => {
    const r = run()
    r.send(overview())
    r.send(materials())
    const next = run(r.context)
    next.send(call('get_guide_overview', receipt({
      handlingPoint: { ...west, itemStatus: 'suspended', availability: 'suspended' },
    }, { region: west.region.code }, { status: 'suspended' })))
    expect(r.context.current.point).toBeUndefined()
    expect(r.context.current.links).toEqual([])
    expect(r.context.current.materials).toBeUndefined()
    expect(next.turn.cards.at(-1)?.status).toBe('suspended')
  })
})

describe('权威条件、窗口、情形、材料', () => {
  it('聚合选项只显示关联有效结果的多选分支，保留结构化条件和窗口', () => {
    const r = run()
    r.send(overview())
    expect(r.turn.cards.map(card => card.kind)).toEqual(['overview', 'situations'])
    expect(r.turn.cards[1].outcomes?.map(row => row.id)).toEqual(['first-result', 'second-result'])
    expect(r.context.current.guideTree[0].options[2].outcomes).toEqual([])
    expect(r.context.current.guideTree[1].options[0].outcomes).toEqual([])
    expect(r.context.current.conditions).toEqual(['已发布条件原文', '适用范围自查'])
    expect(r.context.current.links.map(row => row.kind)).toEqual(['电脑端'])
    expect(r.context.current.places[0].hours).toBe('工作日 9:00—17:00')
    expect(r.context.current.materials).toBeUndefined()
  })

  it('概览缺渠道时保留活动事项和条件，不使用不可用入口', () => {
    const r = run()
    r.send(call('get_guide_overview', receipt(overviewData({ ...west, availability: 'entry_unavailable' }))))
    expect(r.context.current.point?.id).toBe(west.handlingPointId)
    expect(r.context.current.conditions.length).toBeGreaterThan(0)
    expect(r.context.current.links).toEqual([])
    expect(r.context.current.places).toEqual([])
  })

  it('材料只显示回执给出的必要性和份数，并准确区分明确的零及缺失值', () => {
    const r = run()
    r.send(search())
    r.send(materials())
    expect(r.context.current.materials).toMatchObject([
      { name: '合成申请表', required: '必需', amount: '原件 2 份、复印件 0 份', copyNotice: '' },
      { name: '申请补充说明', required: '非必需', amount: '原件 1 份', copyNotice: '当前查询结果未提供复印件份数' },
    ])
    expect(r.turn.cards.at(-1)).toMatchObject({ kind: 'materials', regionName: west.region.name, provenance: { release: 'V5' } })
  })

  it('材料情形必须与请求和发布版本对应，只读取查询回执中的材料行', () => {
    const r = run()
    r.send(overview())
    const base = materialData()
    const mater = { ...base, materials: [{ ...base.materials[0],
      scopeLevel: 'outcome', ownerObjectId: 'wrong-result', ownerObjectName: '无关情形' }] }
    const args = { handlingPointId: west.handlingPointId, selectedOutcomeId: 'first-result', expectedReleaseId: 'V5' }
    r.send(call('list_materials', receipt(mater, { region: west.region.code }), args))
    expect(r.context.current.materials).toBeUndefined()
    expect(r.turn.cards.at(-1)?.status).toBe('invalid')
    const valid = { ...mater, materials: [{ ...mater.materials[0], scopeLevel: 'outcome',
      ownerObjectId: 'first-result', ownerObjectName: '首次办理' }] }
    r.send(call('list_materials', receipt(valid, { region: west.region.code }), args))
    expect(r.context.current.situation).toBe('首次办理')
    expect(r.context.current.outcomeId).toBe('first-result')
  })

  it('兼容 get_scene 和 get_item，按当前实施点读取受理条件原文', () => {
    const scene = run()
    scene.send(search())
    scene.send(call('get_scene', receipt({ scene: { objectId: west.standardObjectId, acceptCondition: '标准条件' },
      implementations: [{ ...west, publishedConditions: [{ originalText: '本地条件' }] }] }),
    { sceneId: west.standardObjectId }))
    expect(scene.context.current.conditions).toEqual(['本地条件', '标准条件'])
    const item = { ...west, handlingPointId: 'item', objectType: 'item_implementation', standardObjectId: 'item-standard' }
    const r = run()
    r.send(search(item))
    r.send(call('get_item', receipt({ item: { ...item, objectId: 'item', acceptCondition: '事项条件' } }),
      { itemId: 'item' }))
    expect(r.turn.cards.at(-1)).toMatchObject({ kind: 'details', lines: ['事项条件'] })
  })

  it.each([undefined, null, ''])('入口未限定渠道 %s 时显示全部已发布链接和窗口', channel => {
    const r = run()
    r.send(search(huangling))
    const onlineUrls = {
      pc: 'https://example.invalid/pc',
      mobile: 'https://example.invalid/mobile',
      wechat: 'https://example.invalid/wechat',
      alipay: 'https://example.invalid/alipay',
    }
    r.send(call('get_handling_entry', receipt({ handlingPoint: {
      ...huangling, entries: {
        onlineUrls,
        handlingPlaces: [{ name: '合成窗口', address: '测试地址', officeHours: '9:00–17:00' }],
      },
    } }, { region: '黄陵', channel }), { handlingPointId: huangling.handlingPointId, channel }))
    const links = [
      { kind: '电脑端', url: onlineUrls.pc },
      { kind: '移动端', url: onlineUrls.mobile },
      { kind: '微信端', url: onlineUrls.wechat },
      { kind: '支付宝', url: onlineUrls.alipay },
    ]
    const places = [{ name: '合成窗口', address: '测试地址', hours: '9:00–17:00' }]
    expect(r.turn.cards.at(-1)).toMatchObject({ kind: 'entry', links, places })
    expect(r.context.current.links).toEqual(links)
    expect(r.context.current.places).toEqual(places)
  })

  it('只从办理入口回执采用可核验的渠道与地址；上传或业务动作字段不会生成链接', () => {
    const r = run()
    r.send(search())
    r.send(call('get_handling_entry', receipt({ handlingPoint: {
      ...west, entries: {
        onlineUrls: { pc: 'https://example.invalid/verified', mobile: 'https://example.invalid/other',
          wechat: 'javascript:example', arbitrary: 'https://example.invalid/unconfirmed' },
        actions: [{ url: 'https://example.invalid/action' }],
        handlingPlaces: [{ name: '待线下接待点' }],
      },
    } }, { channel: 'pc' }), { handlingPointId: west.handlingPointId, channel: 'pc' }))
    expect(r.context.current.links).toEqual([{ kind: '电脑端', url: 'https://example.invalid/verified' }])
    expect(r.context.current.places).toEqual([])
    expect(webEntry('https://name:password@example.invalid/')).toBeUndefined()
    expect(webEntry('https://example.invalid/verified')).toBe('https://example.invalid/verified')
  })
})
