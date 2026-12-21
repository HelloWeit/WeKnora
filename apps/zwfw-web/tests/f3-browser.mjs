// Exercise the built /guide/ entry in Chrome against a loopback-only Embed fixture.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const [build, evidence] = process.argv.slice(2)
assert.ok(build && evidence, 'Expected a built guide directory and an evidence directory')
await mkdir(evidence, { recursive: true })
const profile = await mkdtemp(join(tmpdir(), 'zwfw-f4-chrome-'))
const chromeBin = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const familyQuestion = '我想把职工医保个人账户跟家人绑定共济，需要准备什么材料？'
const changeQuestion = '我想改在西安市办，麻烦核对窗口。'
const nextCaseQuestion = '那如果我临时去外省看病，需要办什么手续、带什么材料？'
const formalQuestion = '请让我选择适合的正式办理情形'
const idleQuestion = '请再查一轮正在执行的材料'
const matter = '就医费用报销一件事'
const xi = { name: matter, region: { name: '西安市', code: '610100' }, handlingPointId: 'a'.repeat(64),
  standardObjectId: 'b'.repeat(64), itemStatus: 'active', availability: 'ok' }
const hl = { ...xi, region: { name: '黄陵县', code: '610632' }, handlingPointId: 'd'.repeat(64) }
const branch = { question: 'e'.repeat(64), first: '1'.repeat(64), second: '2'.repeat(64) }
const windowAddress = '黄陵县导办测试中心一楼'
const office = { name: '医保经办窗口', address: windowAddress, officeHours: '工作日 上午 9:00–12:00' }
const source = 'f3-offline-fixture'
const sessions = new Map()
const queries = []
const late = []
const stopped = []
const unexpected = []
let channelTips = true
const newId = prefix => prefix + '-' + (sessions.size + 1)
const wrap = (data, status = 200) => ({ status, data: { success: true, data } })
const response = (data, reg, status = 'ok') => ({
  structured_content: { status, data, releaseId: 'V5', scope: { sourceId: source, region: reg },
    sourceRefs: [{ sourceId: source, snapshotId: 'offline-example', objectId: hl.handlingPointId }] },
})
function call(operation, data, args = {}, success = true) {
  return { name: 'mcp_offline_' + operation, target: { tool_name: operation, args }, result: { success, data } }
}
function search(...offices) {
  const reg = offices.length === 1 ? offices[0].region.code : undefined
  return call('search_handleable', response({ candidates: offices }, reg), reg ? { regionHint: reg } : {})
}
function materials(point, label, outcome = branch.first) {
  const scope = point.region.code
  const target = { objectId: point.handlingPointId }
  return call('list_materials', response({ target, materials: [{
    materialName: label, form: '纸质', necessity: true, requirementId: 'offline-req-' + scope,
    copies: { originalCopies: 1, copyCopies: 0 }, scopeLevel: 'outcome', ownerObjectId: outcome,
    ownerObjectName: label === '备案承诺书' ? '临时跨省就医备案' : '家庭共济首次绑定',
  }] }, scope), { handlingPointId: target.objectId, region: scope, selectedOutcomeId: outcome, expectedReleaseId: 'V5' })
}
function graph() {
  const node = { objectId: hl.handlingPointId, name: matter, status: 'active', objectType: 'scene_implementation',
    region: hl.region, properties: { handlingPlaces: [office] } }
  const nodes = [node, { objectId: hl.standardObjectId, objectType: 'scene', name: matter }]
  const edges = [[node.objectId, hl.standardObjectId, 'scene_impl_of', '对应一件事']]
  const centerId = node.objectId
  const data = { centerId, depth: 2, truncated: false, nodes, edges: edges.map(([from, to, type, label]) => ({ from, to, type, label })) }
  return call('query_ontology_graph', response(data, hl.region.code), { objectId: centerId, depth: 2 })
}

function aggregate(point, options = true) {
  return call('get_guide_overview', response({
    handlingPoint: point,
    conditions: ['条件原文回执样例'],
    entries: {
      onlineUrls: { pc: origin + '/verified-entry?area=' + point.region.code },
      handlingPlaces: point === hl ? [office] : [{ name: '西安政务测试窗口', address: '西安测试地址' }],
    },
    guideTree: options ? { questions: [{
      questionId: branch.question, question: '您这次属于哪种办理情形？',
      options: [
        { optionId: 'first-opt', optionLabel: '首次绑定', outcomes: [
          { outcomeId: branch.first, outcomeName: '家庭共济首次绑定', hasMaterials: true },
        ] },
        { optionId: 'second-opt', optionLabel: '再次绑定', outcomes: [
          { outcomeId: branch.second, outcomeName: '家庭共济重新绑定', hasMaterials: true },
        ] },
        { optionId: 'empty-opt', optionLabel: '未发布情形', outcomes: [] },
      ],
    }] } : { questions: [] },
  }, point.region.code), { handlingPointId: point.handlingPointId, region: point.region.code })
}
const officeQuestion = '  我在西安看的病，回黄陵老家能办吗，要带啥？\n我想先知道应该去哪个窗口（想先问一楼）。  '
const crossRegionMiss = '我想查西安的另一项服务。'
const safeAnswer = '您可以先核对大致流程，再根据情况联系经办窗口。\n\n' +
  '1. **核对材料清单**。\n2. 向经办窗口咨询具体申请手续。\n' +
  '窗口地址：' + windowAddress + '。 复印件份数请核对下方回执。' +
  '[服务说明](https://unverified.invalid/) <img src="offline-markup-fixture"> handlingPointId ' + branch.first
function plan(query) {
  if (query === familyQuestion) return { tools: [search(xi, hl)], text: '您想在哪里办理？' }
  if (query === hl.region.name) return {
    tools: [call('search_handleable', response({ candidates: [hl] }, '黄陵'), { regionHint: '黄陵' })],
    text: '可以再说明办什么事。',
  }
  if (query === crossRegionMiss) return {
    tools: [call('search_handleable', response({}, undefined, 'no_match'), { regionHint: '西安' })],
    text: '本次没有查到西安的这项服务。',
  }
  if (query === officeQuestion) return {
    tools: [aggregate(hl), materials(hl, '家庭共济承诺书')], text: safeAnswer,
  }
  if (query === nextCaseQuestion) return {
    tools: [materials(hl, '备案承诺书', branch.second)], text: '<guide_reply>可以先核对本次备案的条件。</guide_reply>',
  }
  if (query === '我想咨询未发布的陪诊补贴') return {
    tools: [call('search_handleable', response({}, '黄陵', 'no_match'), { regionHint: '黄陵' })],
    text: '还没有查到这一项。您方便再说说具体想了解什么吗？',
  }
  if (query === formalQuestion) return { tools: [aggregate(hl)], text: '您可以点选情形，也可以用自己的话补充。' }
  if (query.includes('我选择「家庭共济首次绑定」') && query.includes(branch.first)) return {
    tools: [graph(), materials(hl, '家庭共济承诺书')], text: safeAnswer,
  }
  if (query.endsWith('查看办理入口')) return {
    tools: [call('get_handling_entry', response({
      handlingPoint: {
        ...hl, entries: {
          onlineUrls: {
            pc: origin + '/verified-entry?channel=pc',
            mobile: origin + '/verified-entry?channel=mobile',
          },
          handlingPlaces: [office],
        },
      },
    }, '黄陵'), { handlingPointId: hl.handlingPointId })],
    text: '您可以选择线上入口或查看线下窗口。',
  }
  if (query.endsWith('查看办理条件')) return {
    tools: [call('get_scene', response({
      scene: { objectId: hl.standardObjectId }, implementations: [
        { ...hl, objectId: hl.handlingPointId, acceptCondition: '条件原文回执样例' },
      ],
    }, hl.region.code), { sceneId: hl.standardObjectId })],
    text: '可以向经办窗口咨询具体办理条件。',
  }
  if (query === changeQuestion) return { tools: [aggregate(xi, false)], text: '已按西安市查询。' }
  if (query === idleQuestion) return { tools: [materials(xi, '旧会话迟到材料')], text: safeAnswer, hold: 'before-result' }
  throw Error('Unscripted guide request: ' + query)
}
async function readRequest(req) {
  let content = ''
  for await (const data of req) content += data
  return JSON.parse(content || '{}')
}
function json(res, { status, data }) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(data))
}
async function stream(res, handle, query) {
  const fixture = plan(query)
  const messages = sessions.get(handle)
  const id = handle + '-reply-' + messages.length
  const reply = { id, role: 'assistant', content: '', is_completed: false, agent_steps: [{ tool_calls: [] }] }
  messages.push({ id: 'ask-' + id, role: 'user', content: query, created_at: '2026-12-09T09:05:00Z' }, reply)
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
  function event(response_type, data, content) {
    res.write('data: ' + JSON.stringify({ response_type, data, assistant_message_id: id, content }) + '\n\n')
  }
  event('agent_query')
  for (const [index, tool] of fixture.tools.entries()) {
    const tool_call_id = id + '-tool-' + index
    event('tool_call', { tool_call_id, tool_name: tool.name, arguments: tool.target.args })
    await delay(fixture.hold === 'before-result' || (fixture.hold === 'after-search' && index === 1) ? 2200 : 205)
    if (res.destroyed || stopped.includes(id)) {
      late.push({ query: query.split('\n')[0], attempted: tool.target.tool_name })
      if (!res.destroyed) {
        // The real session handler emits a terminal stop event and closes the SSE response.
        event('stop', {})
        res.end()
      }
      return
    }
    reply.agent_steps[0].tool_calls.push(tool)
    event('tool_result', { tool_call_id, tool_name: tool.name, success: tool.result.success, ...tool.result.data })
  }
  reply.content = fixture.text
  reply.is_completed = true
  event('answer', {}, fixture.text)
  event('complete')
  res.end()
}
const contentTypes = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css' }
const server = createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, origin)
    const prefix = '/api/v1/embed/f3-fixture'
    if (pathname.startsWith(prefix)) {
      const tail = pathname.slice(prefix.length)
      if (tail === '/exchange') {
        assert.equal(req.headers.authorization, 'Embed f3-fixture-public')
        return json(res, wrap({ session_token: 'ems_f3_fixture', expires_in: 1800 }))
      }
      assert.equal(req.headers.authorization, 'Embed ems_f3_fixture')
      if (tail === '/config') return json(res, wrap({ allow_file_upload: false }))
      if (tail === '/sessions' && req.method === 'POST') {
        const id = newId('session')
        sessions.set(id, [])
        return json(res, wrap({ id, sig: 'signature-' + id }, 201))
      }
      const handle = tail.split('/')[2]
      assert.ok(sessions.has(handle))
      assert.equal(req.headers['x-embed-session'], 'signature-' + handle)
      if (tail.startsWith('/messages/')) return json(res, wrap(sessions.get(handle)))
      if (tail.endsWith('/stop')) {
        stopped.push((await readRequest(req)).message_id)
        return json(res, wrap({}))
      }
      if (tail.startsWith('/agent-chat/')) {
        const { query } = await readRequest(req)
        queries.push({ handle, query })
        await stream(res, handle, query)
        return
      }
      throw Error('Unexpected API path ' + tail)
    }
    if (pathname === '/guide/config.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript' })
      return res.end('window.ZWFW_EMBED=' + JSON.stringify({
        apiBaseUrl: '', embedChannelId: 'f3-fixture', embedPublishToken: 'f3-fixture-public',
        ...(channelTips ? {
          quickActions: ['conditions', 'materials', 'entry', 'relations'],
          suggestions: [{ title: '医保家庭共济测试引导', ask: familyQuestion }],
        } : {}),
      }))
    }
    if (pathname === '/favicon.ico') return res.writeHead(204).end()
    if (pathname === '/verified-entry') return res.writeHead(200).end('合成办理入口')
    const file = pathname === '/guide/' ? 'index.html' : pathname.slice('/guide/'.length)
    assert.ok(file === 'index.html' || /^assets\/[\w.-]+\.(js|css)$/.test(file), 'Unexpected static path ' + pathname)
    const contents = await readFile(join(build, file))
    res.writeHead(200, { 'Content-Type': contentTypes[extname(file)] })
    res.end(contents)
  } catch (error) {
    unexpected.push(error.message)
    if (!res.headersSent) res.writeHead(500)
    res.end()
  }
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port

const chrome = spawn(chromeBin, [
  '--headless=new', '--remote-debugging-pipe', '--user-data-dir=' + profile,
  '--disable-background-networking', '--disable-component-update', '--disable-sync',
  '--no-first-run', '--no-default-browser-check', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
const exited = once(chrome, 'exit')
const callbacks = new Map()
const consoleErrors = []
let next = 0, buffer = '', targetSession
function command(method, params = {}, sessionId = targetSession) {
  const id = ++next
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      callbacks.delete(id)
      reject(Error('Chrome timed out: ' + method))
    }, 11000)
    callbacks.set(id, result => {
      clearTimeout(timer)
      if (result.error) reject(Error(result.error.message))
      else resolve(result.result)
    })
    chrome.stdio[3].write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0')
  })
}
chrome.stdio[4].on('data', data => {
  buffer += data.toString()
  const messages = buffer.split('\0')
  buffer = messages.pop()
  for (const raw of messages) {
    const event = JSON.parse(raw)
    if (event.id) {
      callbacks.get(event.id)?.(event)
      callbacks.delete(event.id)
    }
    if (event.method === 'Runtime.exceptionThrown') consoleErrors.push(event.params.exceptionDetails.text)
    if (event.method === 'Runtime.consoleAPICalled' && event.params.type === 'error')
      consoleErrors.push(event.params.args.map(arg => arg.value || arg.description).join(' '))
  }
})
const checks = []
const snapshots = []
async function evaluate(expression) {
  const result = await command('Runtime.evaluate', { returnByValue: true, awaitPromise: true,
    expression: '(() => { const $ = s => document.querySelector(s); const $$ = s => Array.from(document.querySelectorAll(s));' +
      ' const txt = s => $(s)?.innerText || ""; return (' + expression + ') })()' })
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
  return result.result.value
}
async function waitFor(expression) {
  const until = Date.now() + 8000
  while (Date.now() < until) {
    if (await evaluate(expression)) return
    await delay(30)
  }
  throw Error('Page condition timed out: ' + expression)
}
async function check(name, expression, expected = true) {
  const value = await evaluate(expression)
  assert.deepEqual(value, expected, name)
  checks.push({ name, observed: value })
}
async function click(text, selector = 'button') {
  const found = await evaluate('$$(' + JSON.stringify(selector) + ').some(el => {' +
    'if (el.innerText.trim() !== ' + JSON.stringify(text) + ' || el.disabled) return false;' +
    'el.click(); return true })')
  assert.equal(found, true, 'Could not find enabled button ' + text)
}
async function key(key, code) {
  await command('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code,
    ...(key === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : {}) })
  await command('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code })
}
async function ask(input) {
  await evaluate('$("textarea").focus()')
  await command('Input.insertText', { text: input })
  await key('Enter', 13)
}
async function size(width, height) {
  await command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await waitFor('innerWidth === ' + width)
}
async function reload() {
  const previous = await evaluate('performance.timeOrigin')
  await command('Page.reload')
  await waitFor('performance.timeOrigin !== ' + previous + ' && ' + ready)
}
async function screenshot(file) {
  const { data } = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  await writeFile(join(evidence, file), Buffer.from(data, 'base64'))
  snapshots.push(file)
}
const ready = 'txt(".connection").includes("匿名会话")'
const idle = '!' + '$(".query-progress")'

const last = '.turn:last-of-type'
const confirmed = 'txt(".area-line").includes("黄陵县")'
const selectable = '$$(".turn:last-of-type .situation-choice button").filter(b => !b.disabled).length === 2'
const noOverflow = 'document.documentElement.scrollWidth === document.documentElement.clientWidth'
let browserVersion
try {
  browserVersion = (await command('Browser.getVersion')).product
  const { targetId } = await command('Target.createTarget', { url: 'about:blank' })
  targetSession = (await command('Target.attachToTarget', { targetId, flatten: true })).sessionId
  await command('Page.enable')
  await command('Runtime.enable')
  await command('Browser.grantPermissions', { origin, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] }, null)
  await size(1440, 900)
  await command('Page.navigate', { url: origin + '/guide/' })
  await waitFor(ready)
  await check('运行配置推荐', 'txt(".suggestions").includes("医保家庭共济测试引导")')
  await check('1440px 无横向溢出', noOverflow)
  await click('医保家庭共济测试引导')
  await waitFor('txt(".query-progress").includes("办理事项与办理地")')
  await check('搜索分步进度', 'txt(".query-progress")', '正在核对办理事项与办理地…')
  await waitFor(idle + ' && $(".fact-candidates")')
  await check('区划候选出现时可以输入且不会从正文生成清单', '!$("textarea").disabled && !$(".fact-materials") && txt(".area-line").includes("尚未确认")')

  await click('选择', '.fact-candidates .point-row button[aria-label^="选择黄陵县"]')
  await waitFor(idle + ' && ' + confirmed)
  assert.equal(queries.at(-1).query, hl.region.name)
  await check('候选点选发送并显示区划名称', 'txt(' + JSON.stringify(last + ' .user-line') + ')', hl.region.name)
  await check('简称命中回执通过页面区划校验', '!$(' + JSON.stringify(last + ' .status-invalid') + ')')

  await ask(officeQuestion)
  await waitFor('txt(".query-progress").includes("办理指引与适用情形")')
  await check('概览分步进度', 'txt(".query-progress")', '正在读取办理指引与适用情形…')
  await waitFor('txt(".query-progress").includes("已发布材料清单")')
  await waitFor(idle + ' && $(".fact-materials")')
  assert.equal(queries.at(-1).query, officeQuestion)
  await check('手输文字连同括号和空白原样显示', '$(' + JSON.stringify(last + ' .user-line span') + ').textContent', officeQuestion)
  await check('聚合概览、权威卡片与右侧窗口', confirmed + ' && txt(".fact-overview").includes("条件原文回执样例")' +
    ' && txt(".fact-materials").includes("以已发布政务事实为准") && txt(".fact-materials").includes("版本 V5")' +
    ' && txt(".window-section").includes(' + JSON.stringify(windowAddress) + ')')
  await check('模型正文保留有序列表、粗体与完整说明；不生成链接或图片', '!!$(".answer ol strong") && !$(".answer a, .answer img")' +
    ' && txt(' + JSON.stringify(last + ' .answer') + ').includes("复印件份数请核对下方回执")' +
    ' && !/unverified|handlingPointId/.test(txt(' + JSON.stringify(last + ' .answer') + '))')
  await check('只激活回执验证的网址', '$$(".entry-link").map(el => el.href)',
    [origin + '/verified-entry?area=' + hl.region.code])
  await evaluate('$(".summary-list input").click()')
  await click('复制材料清单')
  await waitFor('txt(".checklist-tools").includes("已复制")')
  await check('勾选和复制权威清单', '$(".summary-list input").checked && navigator.clipboard.readText().then(s => ' +
    's.includes("家庭共济承诺书 · 必需 · 原件 1 份、复印件 0 份"))')
  await screenshot('1440-materials.png')
  await evaluate('$(' + JSON.stringify(last + ' .answer') + ').scrollIntoView({ block: "start" })')
  await screenshot('1440-answer.png')
  await reload()
  await waitFor('$(".summary-list input")')
  await check('刷新恢复当前区划、窗口、发布版本与勾选项', confirmed +
    ' && $(".summary-list input").checked && txt(".window-section").includes(' + JSON.stringify(windowAddress) + ')' +
    ' && txt(".provenance summary").includes("V5")')
  await check('情形待选仍可继续输入', selectable + ' && !$("textarea").disabled')
  await ask(nextCaseQuestion)
  await waitFor(idle + ' && txt(".summary-list").includes("备案承诺书")')
  assert.equal(queries.at(-1).query, nextCaseQuestion)
  await check('自由补充后保持最新清单且正常剥离旧答复外壳',
    confirmed + ' && !txt(".summary-list").includes("家庭共济承诺书") && txt(' +
    JSON.stringify(last + ' .answer') + ') === "可以先核对本次备案的条件。"')
  await ask('我想咨询未发布的陪诊补贴')
  await waitFor(idle + ' && $(".status-no_match")')
  await check('本区简称未命中保留最近核实的办理点和材料', confirmed + ' && txt(".summary-list").includes("备案承诺书")')
  await reload()
  await check('刷新后本区简称未命中仍保留已核验办理点', confirmed + ' && txt(".summary-list").includes("备案承诺书")')
  await click('查看办理入口')
  await waitFor(idle + ' && $(".fact-entry")')
  await check('未限定渠道的回执显示全部线上入口与线下窗口',
    '[$$('.concat(JSON.stringify(last + ' .entry-link'), ').map(el => el.href), txt(".window-section").includes(',
      JSON.stringify(windowAddress), ')]'),
    [[origin + '/verified-entry?channel=pc', origin + '/verified-entry?channel=mobile'], true])
  await click('查看办理条件')
  await waitFor(idle + ' && $(".fact-details")')
  await check('配置开放的快捷查询与当前版本', 'txt(".fact-details").includes("条件原文回执样例")')
  const shortcutRequest = queries.at(-1).query
  const shortcutLabel = '办理区划：黄陵县。事项：' + matter + '。查看办理条件'
  await check('快捷按钮气泡隐藏区划码和办理点标识', 'txt(' + JSON.stringify(last + ' .user-line') + ')', shortcutLabel)
  assert.ok(shortcutRequest.includes(hl.handlingPointId) && shortcutRequest.includes(hl.region.code))
  await reload()
  await check('刷新后保留快捷按钮气泡', 'txt(' + JSON.stringify(last + ' .user-line') + ')', shortcutLabel)
  const typedShortcut = shortcutRequest.replace(hl.handlingPointId, '测试编号 A123')
  await ask(typedShortcut)
  await waitFor(idle + ' && $(' + JSON.stringify(last + ' .fact-details') + ')')
  assert.equal(queries.at(-1).query, typedShortcut)
  await check('手输与按钮同格式的文字保留括号', 'txt(' + JSON.stringify(last + ' .user-line') + ')', typedShortcut)
  await reload()
  await check('刷新后手输与按钮同格式的文字保持原样', 'txt(' + JSON.stringify(last + ' .user-line') + ')', typedShortcut)
  await ask(formalQuestion)
  await waitFor(selectable)
  await size(900, 900)
  await check('900px 无横向溢出，情形和输入同时可用', noOverflow + ' && !$("textarea").disabled && ' + selectable)
  await screenshot('900-situation.png')
  await evaluate('$(".turn:last-of-type .situation-choice button").focus()')
  await key('Tab', 9)
  await check('Tab 可到下一情形', 'document.activeElement.innerText', '家庭共济重新绑定')
  await key('Tab', 9)
  await evaluate('$(".turn:last-of-type .situation-choice button").focus()')
  await key('Enter', 13)
  await waitFor(idle + ' && txt(".summary-list").includes("家庭共济承诺书")')
  assert.ok(queries.at(-1).query.includes(branch.first))
  await check('情形按钮气泡仅保留区划、事项和情形名称', 'txt(' + JSON.stringify(last + ' .user-line') + ')',
    '办理区划：黄陵县。事项：' + matter + '。我选择「家庭共济首次绑定」。')
  await size(390, 844)
  await check('390px 无横向溢出', noOverflow)
  await click('查看关联服务')
  await waitFor('$(".evidence").open && $(".graph-panel h3")')
  await check('折叠依据可展开并无可见内部哈希', 'txt(".graph-panel").includes("已发布关联服务") && !/[a-f0-9]{64}/i.test(document.body.innerText)')
  await screenshot('390-memo-open.png')
  await click('收起备忘单')
  await waitFor('document.activeElement.matches(".graph-open")')
  await check('收起窄屏备忘单后恢复键盘焦点', 'document.activeElement.matches(".graph-open")')
  await screenshot('390-memo-closed.png')

  await size(1440, 900)
  await ask(crossRegionMiss)
  await waitFor(idle + ' && $(' + JSON.stringify(last + ' .status-no_match') + ')')
  const cleared = 'txt(".area-line").includes("尚未确认") && !$(".summary-list, .window-section, .entry-link")'
  await check('异区划简称未命中清除原办理地、窗口、材料和入口', cleared)
  await reload()
  await check('刷新后异区划未命中的清理结果一致', cleared)
  await ask(changeQuestion)
  await waitFor(idle + ' && txt(".area-line").includes("西安市")')
  await check('新办理点概览替换窗口和有效入口并清理旧清单', '!$(".summary-list") && txt(".window-section").includes("西安政务测试窗口")' +
    ' && $$(".entry-link").length === 1 && $(".entry-link").href.endsWith("area=610100")')
  await reload()
  await check('跨区后刷新不恢复旧清单或旧入口', 'txt(".area-line").includes("西安市") && !$(".summary-list")' +
    ' && $$(".entry-link").length === 1 && $(".entry-link").href.endsWith("area=610100")')
  await ask(idleQuestion)
  await waitFor('txt(".query-progress").includes("已发布材料")')
  await click('新对话')
  await waitFor(ready + ' && $(".welcome")')
  await check('新对话清除状态且重新签名', '!$(".turn") && txt(".area-line").includes("尚未确认")')
  assert.equal(sessions.size, 2)
  channelTips = false
  await reload()
  await check('无通道推荐时显示通用欢迎，不带业务示例；刷新复用新会话',
    '!$(".turn") && !$(".suggestions") && txt(".welcome").includes("办理事项和办理地区")')
  await delay(2300)
  assert.equal(stopped.length, 1)
  assert.equal(late.length, 1)
  await check('旧流迟到事件不污染新对话', '!$(".turn") && !$(".summary-list")')
  assert.equal(sessions.size, 2)
  assert.deepEqual(consoleErrors, [])
  assert.deepEqual(unexpected, [])
} finally {
  const report = { browserVersion, checks, snapshots, sessionsCreated: sessions.size, late, stopped, consoleErrors, unexpected,
    requests: queries.map(({ handle, query }) => ({
      handle, input: query.replace(/[0-9a-f]{64}/gi, '[合成对象ID]'),
    })) }
  await writeFile(join(evidence, 'browser.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify({ browserVersion, checks: checks.length, snapshots, consoleErrors, unexpected }))
  chrome.kill()
  await exited.catch(() => {})
  server.closeAllConnections()
  server.close()
  await rm(profile, { recursive: true, force: true })
}
