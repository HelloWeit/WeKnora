import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// The existing Chrome runner supplies a private profile and intercepts every request in this suite.
export async function checkGraphBrowser({
  command,
  js,
  until,
  goto,
  click,
  shot,
  origin,
  output,
  requests,
  useFixture,
}) {
  const records = [],
    views = [],
    chats = [],
    history = []
  const field = '.companion .graph-content'
  const point = {
    handlingPointId: 'long-point',
    standardObjectId: 'scene',
    name: '医疗材料固定事项',
    region: { code: '990101', name: '青川测试区' },
    itemStatus: 'active',
    availability: 'ok',
  }
  const question = '在青川测试区办理医疗材料固定事项，需要看关联关系。'
  let mode = 'R1'
  const label = '联办事项' + '甲乙丙丁'.repeat(13)
  function call(name, data, status = 'ok') {
    const release = mode === 'R1' ? 'R1' : 'R2'
    return {
      name: 'mcp_fixture_' + name,
      result: {
        success: true,
        data: {
          structured_content: {
            status,
            releaseId: release,
            scope: { sourceId: 'F2固定来源', region: point.region.code },
            sourceRefs: [
              {
                sourceId: 'F2固定来源',
                snapshotId: '快照-' + release + '-' + 's'.repeat(90),
                objectId: point.handlingPointId,
              },
            ],
            data,
          },
        },
      },
    }
  }
  function fixture(tail, request) {
    if (tail === '/messages/s1/load')
      return {
        type: 'application/json',
        body: JSON.stringify({ success: true, data: history }),
      }
    if (tail !== '/agent-chat/s1') return
    const { query } = JSON.parse(request.postData)
    chats.push({ mode, query })
    const qid = String(chats.length)
    const root = point.handlingPointId,
      child = 'joint-' + mode
    const graph = {
      centerId: root,
      depth: 1,
      nodes: [
        {
          objectId: root,
          objectType: 'scene_implementation',
          name: point.name,
        },
        {
          objectId: child,
          objectType: 'item_implementation',
          name: label + mode,
        },
      ],
      edges: [
        {
          id: 'link',
          from: root,
          to: child,
          type: 'joint_item_impl',
          label: '联办事项',
        },
      ],
      truncated: mode === 'R1',
    }
    const found = call('search_handleable', { candidates: [point] })
    let calls
    switch (mode) {
      case 'failure':
        calls = [
          found,
          {
            name: 'mcp_fixture_query_ontology_graph',
            result: { success: false, data: {} },
          },
        ]
        break
      case 'invalid':
        calls = [found, call('query_ontology_graph', { centerId: root })]
        break
      case 'no_match':
      case 'not_found':
      case 'status_unknown':
      case 'suspended':
      case 'cancelled':
      case 'entry_unavailable':
        calls = [call('get_handling_entry', {}, mode)]
        break
      default:
        calls = [
          found,
          call('list_materials', {
            target: { objectId: root },
            materials: [{ materialName: '材料-' + mode, copies: { originalCopies: 1 } }],
          }),
          call('get_handling_entry', {
            handlingPoint: {
              ...point,
              entries: {
                onlineUrls: { pc: origin + '/sample.html?fixture=' + mode },
              },
            },
          }),
          call('query_ontology_graph', graph),
        ]
    }
    const events = [
      { response_type: 'agent_query', assistant_message_id: 'a' + qid },
      ...calls.map((c) => ({
        response_type: 'tool_result',
        data: {
          tool_name: c.name,
          success: c.result.success,
          ...c.result.data,
        },
      })),
    ]
    if (mode !== 'cut') events.push({ response_type: 'complete', done: true })
    history.push(
      { id: 'u' + qid, role: 'user', content: query },
      {
        id: 'a' + qid,
        role: 'assistant',
        content: '',
        is_completed: mode !== 'cut',
        agent_steps: [{ tool_calls: calls }],
      },
    )
    return {
      type: 'text/event-stream',
      body: events.map((e) => 'event: message\ndata: ' + JSON.stringify(e) + '\n\n').join(''),
    }
  }
  useFixture(fixture)
  await command('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
  async function check(name, actual, expected = true) {
    const value = await actual
    const item = { name, actual: value, expected }
    records.push(item)
    assert.deepEqual(value, expected, name)
  }
  const el = (s) => 'document.querySelector(' + JSON.stringify(s) + ')'
  const visible = (s) => 'Boolean(' + el(s) + '?.getClientRects().length)'
  const words = (s) => '(' + el(s) + '?.innerText || "")'
  const scoped = (s) => field + ' ' + s
  function key(key, code = key, vk = key === 'Enter' ? 13 : key === 'Escape' ? 27 : 9) {
    return (async () => {
      await command('Input.dispatchKeyEvent', {
        type: 'keyDown',
        ...(key === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : {}),
        key,
        code,
        windowsVirtualKeyCode: vk,
      })
      await command('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key,
        code,
        windowsVirtualKeyCode: vk,
      })
    })()
  }
  async function activate(selector) {
    await until(visible(selector))
    await js(el(selector) + '.focus()')
    await key('Enter')
  }
  async function viewport(width, height) {
    await command('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await until('window.innerWidth === ' + width)
  }
  async function reload(ready) {
    await js('window.__f2before=true')
    await command('Page.reload')
    await until('!window.__f2before && ' + ready)
  }
  async function submit() {
    await until('!!document.querySelector(".connection.online")')
    await js(
      '(()=>{const q=document.querySelector("textarea");q.value=' +
        JSON.stringify(question) +
        ';q.dispatchEvent(new Event("input",{bubbles:true}))})()',
    )
    await click('发送')
    await until(
      'document.querySelector(".composer").getAttribute("aria-busy") === "false"',
    )
  }
  async function openNarrow() {
    if (!(await js(visible('.companion')))) await activate('.status-summary')
    await until(visible('.companion'))
  }
  try {
    await goto('/sample.html?case=graph')
    await until(visible('.graph-panel'))
    await check('固定样例显著标识', js('document.body.innerText.includes("固定样例")'))
    for (const [width, height] of [
      [1920, 1080],
      [1280, 800],
      [1024, 768],
      [1023, 768],
      [900, 768],
      [390, 844],
    ]) {
      await viewport(width, height)
      await until(width < 1024 ? visible('.status-summary') : '!' + visible('.status-summary'))
      const narrow = width < 1024
      if (narrow) {
        await check(width + ' 默认收折', js('!' + visible('.companion')))
        await activate('.status-summary')
        await until(el('.status-summary') + '.getAttribute("aria-expanded")==="true"')
        await check(width + ' 开合键盘焦点', js('document.activeElement.matches(".panel-close")'))
      } else {
        await check(
          width + ' 双栏并排',
          js(
            el('.conversation') +
              '.getBoundingClientRect().right<=' +
              el('.companion') +
              '.getBoundingClientRect().left',
          ),
        )
      }
      await check(
        width + ' 图谱与版本可读',
        js(visible('.graph-panel .release') + ' && ' + words(field) + '.includes("经办机构")'),
      )
      await check(
        width + ' 方向与截断',
        js(
          words(field) +
            '.includes("→ 联办事项 →") && ' +
            words(field) +
            '.includes("仅返回部分关系")',
        ),
      )
      await check(
        width + ' 无整页横向滚动',
        js('document.documentElement.scrollWidth <= window.innerWidth'),
      )
      await check(
        width + ' 无图内横向溢出',
        js(el(field) + '.scrollWidth <= ' + el(field) + '.clientWidth+1'),
      )
      await js(el('.graph-panel h3') + '.scrollIntoView({block:"nearest"})')
      if ([1920, 1280, 900, 390].includes(width)) await shot('f2-' + width + '.png')
      views.push({ width, height, narrow })
      if (narrow) {
        await js(el('.panel-close') + '.focus()')
        await key('Escape')
        await until('!' + visible('.companion'))
        await check(
          width + ' 收起返回摘要',
          js('document.activeElement.matches(".status-summary")'),
        )
      }
    }
    await activate('.turn:last-of-type .graph-open')
    await until('document.activeElement.matches(".graph-panel h3")')
    await check('移动从对话定位图谱', js(visible('.companion')))
    await key('Escape')
    await until('!' + visible('.companion'))
    await check('移动返回原明细按钮', js('document.activeElement.matches(".graph-open")'))
    await viewport(1280, 850)
    await until(visible('.graph-panel'))
    await js(el(scoped('summary')) + '.focus()')
    await key('Enter')
    await check('键盘折叠关系组', js('!' + el(scoped('.graph-group')) + '.open'))
    await key('Enter')
    await key('Tab')
    await check(
      'Tab 进入有向关系的节点',
      js('document.activeElement.matches(".graph-edge button")'),
    )
    await activate(scoped('button[aria-label="追问门诊费用报销"]'))
    await until(words(scoped('.graph-center b')) + '==="门诊费用报销"')
    await check(
      '从联办节点查看入边，方向不反转',
      js(
        'Array.from(' +
          el(field) +
          '.querySelectorAll(".graph-edge")).some(e=>e.firstElementChild.textContent==="就医费用报销一件事"&&e.lastElementChild.textContent==="门诊费用报销")',
      ),
    )
    await activate(scoped('button[aria-label="追问青川测试区共用申请表"]'))
    await until(visible('.graph-shared'))
    await check(
      '同一材料两条事项路径',
      js(
        'Array.from(' +
          el(field) +
          '.querySelectorAll(".graph-edge")).filter(e=>e.lastElementChild.textContent==="青川测试区共用申请表").length',
      ),
      2,
    )
    const graphText = await js(words(field))
    await reload(visible('.graph-shared'))
    await check('材料为中心的已完成历史原样回放', js(words(field)), graphText)
    await check(
      '历史关系无可执行追问',
      js('!document.querySelector(".turn:not(:last-of-type) .graph-edge button")'),
    )
    await check('固定样例无 API 调用', requests.filter((r) => r.path.startsWith('/api')).length, 0)
    await shot('f2-material.png')

    await js('sessionStorage.removeItem("zwfw.fixed:clarify")')
    await goto('/sample.html?case=clarify')
    await until(visible('.welcome'))
    await click('残疾人服务一件事')
    await until(visible('.prompt-box'))
    await activate('.prompt-box .choices button')
    await activate('.prompt-box button.confirm')
    await until(words('.area-line strong') + '==="青川测试区"')
    await click('查看已发布关系')
    await until(visible('.graph-panel'))
    await click('切换')
    await js(
      el('.change-area input') +
        '.value="云溪测试区";' +
        el('.change-area input') +
        '.dispatchEvent(new Event("input",{bubbles:true}))',
    )
    await click('确认', '.change-area button')
    await until(words('.area-line strong') + '==="云溪测试区"')
    await check('跨区清空当前图与入口', js('!document.querySelector(".graph-panel, a.entry-link")'))
    await click('查看已发布关系')
    await until(visible('.graph-panel'))
    await check(
      '同名事项他区关系只来自新办理点',
      js(
        words(field) +
          '.includes("云溪测试区综合服务窗口") && !' +
          words(field) +
          '.includes("青川测试区综合服务窗口")',
      ),
    )
    await reload(visible('.graph-panel'))
    await check(
      '换区后刷新不回旧图',
      js(
        words(field) +
          '.includes("云溪测试区综合服务窗口") && !' +
          words(field) +
          '.includes("青川测试区综合服务窗口")',
      ),
    )

    await js('sessionStorage.clear()')
    await goto('/index.html')
    await until(visible('.welcome'))
    await submit()
    await until(visible('.graph-panel'))
    await check(
      '合成原生协议首次版本和入口',
      js(
        words('.graph-panel .release') +
          '==="R1" && ' +
          el('a.entry-link') +
          '.href.endsWith("R1")',
      ),
    )
    mode = 'R2'
    await submit()
    await until(words('.graph-panel .release') + '==="R2"')
    await check(
      '同点换版不显示旧图或旧入口',
      js(
        words(field) +
          '.includes("甲乙丙丁R2") && !' +
          words(field) +
          '.includes("甲乙丙丁R1") && Array.from(document.querySelectorAll("a.entry-link")).every(a=>a.href.endsWith("R2"))',
      ),
    )
    await check(
      '换版只显示本版出处及截断状态',
      js(
        words('.companion .provenance') +
          '.includes("R2") && !' +
          words(field) +
          '.includes("仅返回部分关系")',
      ),
    )
    for (const w of [1920, 1280, 900, 390]) {
      await viewport(w, w === 1920 ? 1080 : 844)
      if (w < 1024) await openNarrow()
      await until(visible(field))
      await js(el('.companion .provenance details') + '.open=true')
      await check(
        w + ' 长事项名及出处保留全文',
        js(
          words(field) +
            '.includes(' +
            JSON.stringify(label + 'R2') +
            ') && ' +
            words('.companion .provenance') +
            '.includes(' +
            JSON.stringify('s'.repeat(90)) +
            ')',
        ),
      )
      await check(
        w + ' 长名称和出处不撑宽',
        js(
          'document.documentElement.scrollWidth <= innerWidth && ' +
            el(field) +
            '.scrollWidth <= ' +
            el(field) +
            '.clientWidth+1',
        ),
      )
    }
    await viewport(1280, 850)
    const expected = {
      no_match: '没有匹配',
      not_found: '未找到',
      suspended: '暂停',
      cancelled: '取消',
      status_unknown: '尚未明确',
      entry_unavailable: '没有已发布',
      invalid: '无法核对',
      failure: '暂时无法查询',
    }
    for (const [state, reason] of Object.entries(expected)) {
      mode = state
      await submit()
      await until(words('.side-notice') + '.includes(' + JSON.stringify(reason) + ')')
      await check(
        state + ' 无当前图、材料或入口',
        js('!document.querySelector(".graph-panel, .companion .summary-list li, a.entry-link")'),
      )
    }
    await shot('f2-unavailable.png')
    mode = 'cut'
    await click('重新查询', '.turn:last-of-type .retry-query')
    await until(visible('.turn:last-of-type .interrupted'))
    await check(
      '实际事件流中断剔除不完整事实',
      js('!document.querySelector(".turn:last-of-type .fact-card,.graph-panel,a.entry-link")'),
    )
    await reload(visible('.turn:last-of-type .interrupted'))
    await check(
      '刷新未完成轮次无事实或入口',
      js('!document.querySelector(".graph-panel, .companion .summary-list li, a.entry-link")'),
    )
    const before = chats.length
    mode = 'recovery'
    await click('重新查询', '.turn:last-of-type .retry-query')
    await until(visible('.graph-panel'))
    await check('恢复须有一次新的主动查询', chats.length - before, 1)
    await check(
      '恢复使用新查询回包',
      js(
        words(field) +
          '.includes("甲乙丙丁recovery") && ' +
          el('a.entry-link') +
          '.href.endsWith("recovery")',
      ),
    )
    await check(
      '故障与恢复没有样例回退',
      js('location.pathname==="/index.html"&&!document.querySelector(".sample-picker")'),
    )
    await check(
      '所有请求均在受控前端 Origin',
      requests.every((r) => r.origin === origin),
    )
  } finally {
    await writeFile(
      join(output, 'graph-browser.json'),
      JSON.stringify(
        {
          layer: '固定样例和浏览器合成协议，未连真实通道',
          views,
          records,
          chats,
          requests,
        },
        null,
        2,
      ) + '\n',
    )
  }
}
