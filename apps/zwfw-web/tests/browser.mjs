import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'

const origin = new URL(process.argv[2] || 'http://127.0.0.1:18746').origin
assert.equal(new URL(origin).hostname, '127.0.0.1', 'Use the dedicated loopback preview')
const output = process.argv[3] || (await mkdtemp(join(tmpdir(), 'zwfw-browser-results-')))
await mkdir(output, { recursive: true })
const profile = await mkdtemp(join(tmpdir(), 'zwfw-chrome-'))
const chrome =
  process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const child = spawn(
  chrome,
  [
    '--headless=new',
    '--remote-debugging-pipe',
    '--user-data-dir=' + profile,
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
)
const exited = once(child, 'exit')
const waiting = new Map(),
  checks = [],
  requests = [],
  errors = []
let counter = 0,
  buffer = '',
  session = '',
  intercept = false,
  denied = false
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
function command(method, params = {}, sessionId = session) {
  const id = ++counter
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      waiting.delete(id)
      reject(Error('Chrome timeout: ' + method))
    }, 12000)
    waiting.set(id, (message) => {
      clearTimeout(timer)
      if (message.error) reject(Error(message.error.message))
      else resolve(message.result)
    })
    child.stdio[3].write(
      JSON.stringify({
        id,
        method,
        params,
        ...(sessionId ? { sessionId } : {}),
      }) + '\0',
    )
  })
}
const area = { code: '990101', name: '青川测试区' },
  name = '就医费用报销一件事'
const point = {
  name,
  handlingPointId: 'medical-01',
  objectId: 'medical-01',
  standardObjectId: 'medical',
  region: area,
  itemStatus: 'active',
  availability: 'ok',
}
const destination = origin + '/sample.html?case=noEntry'
const calls = [
  ['search_handleable', { candidates: [point] }],
  [
    'list_materials',
    {
      target: { objectId: point.objectId },
      materials: [
        {
          materialName: '协议样例表',
          form: '纸质',
          necessity: true,
          copies: { originalCopies: 2 },
        },
      ],
    },
  ],
  [
    'get_handling_entry',
    {
      handlingPoint: { ...point, entries: { onlineUrls: { pc: destination } } },
    },
  ],
].map(([tool, data]) => ({
  name: 'mcp_test_' + tool,
  result: {
    success: true,
    data: {
      structured_content: {
        status: 'ok',
        scope: { sourceId: '协议样例库', region: area.code },
        releaseId: 'F1-契约03',
        sourceRefs: [{ sourceId: '协议样例库', snapshotId: 'F1-C03' }],
        data,
      },
    },
  },
}))
const question = '在青川测试区办理就医费用报销一件事，需要哪些材料？'
let graphFixture
const graphRequests = []
let completed = false,
  clarifying = false,
  resolved = false
const clarifyQuestion = '我住在青川测试区，想了解就医费用报销一件事。'
const pending = {
  kind: 'ask_user',
  pending_id: 'p1',
  request: { question: '请选择实际办理区划', options: [area.name] },
}
async function route({ requestId, request }) {
  const u = new URL(request.url),
    path = u.pathname
  if (graphFixture) {
    graphRequests.push({ method: request.method, origin: u.origin, path })
    if (
      u.origin !== origin ||
      !(
        path === '/config.js' ||
        path.startsWith('/api/v1/embed/browser-fixture/') ||
        (request.method === 'GET' &&
          (['/sample.html', '/index.html', '/favicon.ico'].includes(path) ||
            path.startsWith('/assets/')))
      )
    ) {
      await command('Fetch.failRequest', {
        requestId,
        errorReason: 'BlockedByClient',
      })
      throw Error('Unexpected graph regression destination ' + u.origin + path)
    }
    if (path !== '/config.js' && !path.startsWith('/api/')) {
      await command('Fetch.continueRequest', { requestId })
      return
    }
  }
  assert.equal(u.origin, origin)
  let body,
    type = 'application/json',
    status = 200
  if (path === '/config.js') {
    type = 'application/javascript'
    body =
      'window.ZWFW_EMBED=' +
      JSON.stringify({
        apiBaseUrl: origin,
        embedChannelId: 'browser-fixture',
        embedPublishToken: 'fixture-publish',
      })
  } else {
    const tail = path.replace('/api/v1/embed/browser-fixture', ''),
      headers = Object.fromEntries(
        Object.entries(request.headers).map(([k, v]) => [k.toLowerCase(), v]),
      )
    requests.push(tail)
    assert.equal(
      headers.authorization,
      'Embed ' + (tail === '/exchange' ? 'fixture-publish' : 'ems_fixture'),
    )
    if (!['/config', '/exchange', '/sessions'].includes(tail))
      assert.equal(headers['x-embed-session'], 'fixture-signature')
    const fixture = graphFixture?.(tail, request)
    if (fixture) {
      type = fixture.type
      body = fixture.body
    } else if (tail === '/exchange' && denied) {
      status = 503
      body = '{}'
    } else if (tail === '/exchange')
      body = JSON.stringify({
        success: true,
        data: { session_token: 'ems_fixture', expires_in: 1800 },
      })
    else if (tail === '/config')
      body = JSON.stringify({
        success: true,
        data: { allow_file_upload: false },
      })
    else if (tail === '/sessions')
      body = JSON.stringify({
        success: true,
        data: { id: 's1', sig: 'fixture-signature' },
      })
    else if (tail === '/messages/s1/load') {
      const messages = completed
        ? [
            { id: 'u1', role: 'user', content: question },
            {
              id: 'm1',
              role: 'assistant',
              content: '已返回协议样例。',
              is_completed: true,
              agent_steps: [{ tool_calls: calls }],
            },
          ]
        : []
      if (clarifying)
        messages.push(
          { id: 'u2', role: 'user', content: clarifyQuestion },
          {
            id: 'm2',
            role: 'assistant',
            content: resolved ? '已按您选择的办理区划查询。' : '',
            is_completed: resolved,
            agent_steps: resolved
              ? [
                  {
                    tool_calls: [
                      calls[0],
                      {
                        name: 'ask_user',
                        result: {
                          success: true,
                          data: {
                            answered: true,
                            answer: { selected: [area.name] },
                          },
                        },
                      },
                      calls[1],
                    ],
                  },
                ]
              : [],
          },
        )
      body = JSON.stringify({ success: true, data: messages })
    } else if (tail === '/sessions/s1/prompts/p1') {
      assert.deepEqual(JSON.parse(request.postData), {
        kind: 'ask_user',
        response: { selected: [area.name] },
      })
      resolved = true
      body = JSON.stringify({ success: true, resumed: true })
    } else if (tail === '/agent-chat/s1') {
      const input = JSON.parse(request.postData)
      assert.deepEqual(Object.keys(input).sort(), ['agent_enabled', 'query'])
      assert.equal(input.agent_enabled, true)
      type = 'text/event-stream'
      let events
      if (input.query === clarifyQuestion) {
        clarifying = true
        events = [
          { response_type: 'agent_query', assistant_message_id: 'm2' },
          {
            response_type: 'tool_result',
            data: {
              tool_name: calls[0].name,
              success: true,
              ...calls[0].result.data,
            },
          },
          {
            response_type: 'agent_prompt_required',
            data: { ...pending, assistant_message_id: 'm2' },
          },
          { response_type: 'run_suspended', data: { pending_id: 'p1' } },
          {
            response_type: 'complete',
            data: { suspended: { pending_id: 'p1' } },
          },
        ]
      } else {
        assert.equal(input.query, question)
        completed = true
        events = [
          { response_type: 'agent_query', assistant_message_id: 'm1' },
          ...calls.map((c) => ({
            response_type: 'tool_result',
            data: { tool_name: c.name, success: true, ...c.result.data },
          })),
          { response_type: 'answer', content: '已返回协议样例。' },
          { response_type: 'complete', done: true },
        ]
      }
      body = events.map((e) => 'event: message\ndata: ' + JSON.stringify(e) + '\n\n').join('')
    } else throw Error('Unexpected fixture path: ' + tail)
  }
  await command('Fetch.fulfillRequest', {
    requestId,
    responseCode: status,
    responseHeaders: [{ name: 'Content-Type', value: type + '; charset=utf-8' }],
    body: Buffer.from(body).toString('base64'),
  })
}
child.stdio[4].setEncoding('utf8')
child.stdio[4].on('data', (chunk) => {
  buffer += chunk
  let end
  while ((end = buffer.indexOf('\0')) !== -1) {
    const msg = JSON.parse(buffer.slice(0, end))
    buffer = buffer.slice(end + 1)
    if (msg.id) {
      const done = waiting.get(msg.id)
      waiting.delete(msg.id)
      done?.(msg)
    }
    if (msg.method === 'Fetch.requestPaused' && intercept)
      route(msg.params).catch((e) => errors.push(e.message))
    if (msg.method === 'Runtime.exceptionThrown')
      errors.push(
        msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text,
      )
  }
})
async function js(expression) {
  const r = await command('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  })
  if (r.exceptionDetails)
    throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
  return r.result.value
}
async function until(expression) {
  for (let i = 0; i < 100; i++) {
    if (await js(expression)) return
    await sleep(70)
  }
  throw Error('Page condition not met: ' + expression)
}
async function goto(path) {
  await command('Page.navigate', { url: origin + path })
}
async function click(label, selector = 'button') {
  const query =
    '[...document.querySelectorAll(' +
    JSON.stringify(selector) +
    ')].find(e=>e.textContent.trim()===' +
    JSON.stringify(label) +
    ' && !e.disabled)'
  await until('!!(' + query + ')')
  await js('(' + query + ').click()')
}
async function shot(filename) {
  const r = await command('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  })
  await writeFile(join(output, filename), Buffer.from(r.data, 'base64'))
}
const side = "document.querySelector('.companion')?.innerText || ''"
const page = 'document.body.innerText'
try {
  const target = await command('Target.createTarget', { url: 'about:blank' }, '')
  session = (
    await command('Target.attachToTarget', { targetId: target.targetId, flatten: true }, '')
  ).sessionId
  await command('Page.enable')
  await command('Runtime.enable')
  await command('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await goto('/sample.html')
  await until('(' + side + ').includes("费用报销申请表（样例）")')
  assert.match(await js(side), /原件 1 份/)
  assert.match(await js(side), /样例 R03/)
  await shot('01-medical.png')
  checks.push('Chrome 固定样例材料、份数、版本及来源')
  await click('查看办理条件')
  await until(page + '.includes("在已发布实施点办理相应事项")')
  await click('查看办理入口')
  await until('!!document.querySelector(".entry-link")')
  assert.equal(
    await js('document.querySelector(".entry-link").getAttribute("rel")'),
    'noopener noreferrer',
  )
  checks.push('条件与有效入口')
  await goto('/sample.html?case=clarify')
  await click('就医费用报销一件事')
  await until(
    'document.querySelector(".sample-picker select")?.value === "medical" && !!document.querySelector(".connection.online")',
  )
  await click('切换')
  await js(
    '(()=>{const b=document.querySelector(".change-area input"); b.value="云溪测试区"; b.dispatchEvent(new Event("input",{bubbles:true}))})()',
  )
  await click('确认', '.change-area button')
  await until(
    'document.querySelector(".turn:last-of-type .answer")?.textContent.includes("没有这个事项的固定样例")',
  )
  await js('window.__beforeMissingAreaReload=true')
  await command('Page.reload')
  await until('!window.__beforeMissingAreaReload && !!document.querySelector(".connection.online")')
  assert.match(await js(side), /没有匹配/)
  assert.equal(
    await js('document.querySelectorAll(".companion .summary-list li, a.entry-link").length'),
    0,
  )
  checks.push('欢迎页切换到医疗固定样例，缺少地区样例时刷新也没有旧材料或入口')
  await goto('/sample.html?case=clarify')
  await click('残疾人服务一件事')
  await until('!!document.querySelector(".prompt-box")')
  await shot('02-clarification.png')
  await click('云溪测试区')
  await click('确认选择')
  await until('(' + side + ').includes("990102")')
  const summary = await js(side)
  const questionText = await js('document.querySelector(".user-line").textContent')
  await js('window.__beforeCompletedReload=true')
  await command('Page.reload')
  await until('(' + side + ').includes("辅助服务申请说明")')
  await until('!window.__beforeCompletedReload && !!document.querySelector(".connection.online")')
  assert.equal(await js(side), summary)
  assert.equal(await js('document.querySelector(".user-line").textContent'), questionText)
  await click('切换')
  await js(
    'const b=document.querySelector(".change-area input"); b.value="青川测试区"; b.dispatchEvent(new Event("input",{bubbles:true}))',
  )
  await click('确认', '.change-area button')
  await until('(' + side + ').includes("990101")')
  assert.ok(!(await js(side)).includes('990102'))
  checks.push('实际澄清选择、换区、刷新回放')
  for (const [key, expected] of [
    ['suspended', '暂停'],
    ['cancelled', '取消'],
    ['noMatch', '本次查询范围内没有匹配的已发布事项。'],
    ['noEntry', '没有已发布'],
    ['down', '暂时无法查询'],
    ['pending', '重新提问'],
    ['newer', '原件 2 份'],
  ]) {
    await goto('/sample.html?case=' + key)
    await until(page + '.includes(' + JSON.stringify(expected) + ')')
    assert.equal(await js('document.querySelectorAll(".entry-link").length'), 0)
    if (key === 'down') await shot('03-unavailable.png')
  }
  checks.push('无候选、暂停、取消、无渠道、上游错误、刷新中断、版本变化')
  intercept = true
  await command('Fetch.enable', {
    patterns: [{ urlPattern: origin + '/config.js' }, { urlPattern: origin + '/api/v1/embed/*' }],
  })
  denied = true
  await goto('/index.html')
  await until(page + '.includes("HTTP 503")')
  assert.deepEqual(requests, ['/exchange'])
  denied = false
  await click('重试连接')
  await until(page + '.includes("您想咨询什么事项")')
  await js(
    'const q=document.querySelector("textarea");q.value=' +
      JSON.stringify(question) +
      ';q.dispatchEvent(new Event("input",{bubbles:true}))',
  )
  await click('发送')
  await until('!!document.querySelector(".entry-link")')
  assert.match(await js(side), /协议样例表/)
  assert.match(await js(side), /原件 2 份/)
  assert.match(await js(side), /F1-契约03/)
  await command('Page.reload')
  await until('!!document.querySelector(".entry-link")')
  const link = await js('document.querySelector(".entry-link").href')
  assert.equal(link, destination)
  await command('Page.bringToFront')
  const center = await js(
    '(()=>{const a=document.querySelector(".entry-link");a.scrollIntoView({block:"center"});const r=a.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()',
  )
  await command('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    button: 'left',
    clickCount: 1,
    ...center,
  })
  await command('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    button: 'left',
    clickCount: 1,
    ...center,
  })
  let opened = false
  for (let i = 0; i < 50; i++) {
    const list = await command('Target.getTargets', {}, '')
    if (list.targetInfos.some((t) => t.url === destination && t.targetId !== target.targetId)) {
      opened = true
      break
    }
    await sleep(80)
  }
  assert.ok(opened, 'existing destination opened in another tab')
  assert.equal(requests.filter((p) => p === '/sessions').length, 1)
  checks.push('浏览器契约替身验证交换失败、真实前端请求形状、SSE、签名历史与新标签跳转')
  await command('Page.bringToFront')
  await js(
    '(()=>{const q=document.querySelector("textarea");q.value=' +
      JSON.stringify(clarifyQuestion) +
      ';q.dispatchEvent(new Event("input",{bubbles:true}))})()',
  )
  await click('发送')
  await until('!!document.querySelector(".prompt-box")')
  await click(area.name, '.prompt-box button')
  await click('确认选择')
  await until(page + '.includes("已按您选择的办理区划查询")')
  assert.match(await js(side), /青川测试区/)
  assert.match(await js(side), /协议样例表/)
  checks.push('原生提示契约替身验证暂停后回传选择及签名历史恢复')
  if (process.argv.includes('--f2')) {
    const { checkGraphBrowser } = await import('./graph-browser.mjs')
    await checkGraphBrowser({
      command,
      js,
      until,
      goto,
      click,
      shot,
      origin,
      output,
      requests: graphRequests,
      useFixture: (f) => {
        graphFixture = f
      },
    })
  }
  assert.deepEqual(errors, [])
  const proof = {
    layer: '固定样例与浏览器契约替身，不含真实匿名通道或三方调用',
    chrome: (await command('Browser.getVersion', {}, '')).product,
    checks,
    requests,
  }
  await writeFile(join(output, 'browser.json'), JSON.stringify(proof, null, 2) + '\n')
  console.log(proof.chrome, checks.length + ' groups passed', output)
} finally {
  await command('Browser.close', {}, '').catch(() => {})
  await exited
  await rm(profile, { recursive: true, force: true })
}
