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
      JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0',
    )
  })
}
child.stdio[4].setEncoding('utf8')
child.stdio[4].on('data', (chunk) => {
  buffer += chunk
  let end
  while ((end = buffer.indexOf('\0')) !== -1) {
    const msg = JSON.parse(buffer.slice(0, end))
    buffer = buffer.slice(end + 1)
    if (msg.method === 'Network.requestWillBeSent') {
      const {url, method} = msg.params.request
      if (/^https?:/.test(url)) {const u = new URL(url); httpEvents.push({method,origin:u.origin,path:u.pathname})}
    }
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
  const r = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  await writeFile(join(output, filename), Buffer.from(r.data, 'base64'))
}

const httpEvents = [], contractCalls = [], results = [], notes = {}
let currentGroup, targetId, fixture, wireNum = 0
const delivered = 'F1-回归固定来源', otherArea = {code:'990102',name:'云溪测试区'}
const knownPoint = {handlingPointId:'access-02',objectId:'access-02',standardObjectId:'access',name:'残疾人服务一件事',objectType:'scene_implementation',region:otherArea,itemStatus:'active',availability:'ok'}
function wire(tool, data, release='回归 R03', region='990102', success=true) {
  return {response_type:'tool_result',data:{tool_name:'mcp_fixture_'+tool,success,structured_content:{status:'ok',scope:{sourceId:delivered,region},sourceRefs:[{sourceId:delivered,snapshotId:release==='回归 R03'?'REG-S03':'REG-S04'}],releaseId:release,data}}}
}
function testMats(name, n, release, region='990102', id=knownPoint.objectId) {
  return wire('list_materials',{target:{objectId:id,name:knownPoint.name,objectType:'scene_implementation'},materials:[{materialName:name,copies:{originalCopies:n},form:'纸质',necessity:true}]},release,region)
}
function testEntry() {return wire('get_handling_entry',{handlingPoint:{...knownPoint,entries:{onlineUrls:{pc:origin+'/sample.html?case=noEntry'}}}})}
async function route({requestId,request}) {
  const u = new URL(request.url)
  assert.equal(u.origin,origin)
  let body,type='application/json'
  if (u.pathname==='/config.js') {
    type='application/javascript'
    body='window.ZWFW_EMBED='+JSON.stringify({apiBaseUrl:origin,embedChannelId:'f1-local-qa',embedPublishToken:'fixture-publish'})
  } else {
    const path=u.pathname.replace('/api/v1/embed/f1-local-qa','')
    contractCalls.push({case:fixture.id,path,method:request.method})
    if (path==='/exchange') body={success:true,data:{session_token:'ems_qa_fixture',expires_in:1800}}
    else if(path==='/config') body={success:true,data:{allow_file_upload:false}}
    else if(path==='/sessions') body={success:true,data:{id:'qa',sig:'fixture-signature'}}
    else if(path==='/messages/qa/load') body={success:true,data:[]}
    else if(path==='/agent-chat/qa') {
      const query=JSON.parse(request.postData).query
      const events=[{response_type:'agent_query',assistant_message_id:'m'+(++wireNum)}]
      if(fixture.prompt) {
        const prompt={kind:'ask_user',pending_id:'q'+wireNum,request:fixture.prompt}
        events.push({response_type:'agent_prompt_required',data:prompt},
          {response_type:'run_suspended',data:{pending_id:prompt.pending_id}},
          {response_type:'complete',done:true,data:{suspended:{pending_id:prompt.pending_id}}})
      } else {
        fixture.round=(fixture.round||0)+1
        events.push(...fixture.facts(query,fixture.round),{response_type:'answer',content:'已返回本地固定查询结果。'},{response_type:'complete',done:true})
      }
      type='text/event-stream'
      body=events.map(e=>'event: message\ndata: '+JSON.stringify(e)+'\n\n').join('')
    } else throw Error('Unexpected synthetic route '+path)
  }
  await command('Fetch.fulfillRequest',{requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:type+'; charset=utf-8'}],body:Buffer.from(typeof body==='string'?body:JSON.stringify(body)).toString('base64')})
}
async function qa(name,fn) {
  const group={name,assertions:[]}
  results.push(group); currentGroup=group
  try {await fn()} catch(e) {group.runnerError=e.message}
  console.log(group.name,group.runnerError||group.assertions.filter(x=>!x.ok).map(x=>x.label).join(' / ')||'passed')
}
function check(label,actual,expected) {
  const ok=JSON.stringify(actual)===JSON.stringify(expected)
  currentGroup.assertions.push(ok?{label,ok}:{label,ok,expected,actual})
}
async function fresh(path, response) {
  if(targetId) {await command('Target.closeTarget',{targetId},'');session=''}
  intercept=false; fixture=response
  targetId=(await command('Target.createTarget',{url:'about:blank'},'')).targetId
  session=(await command('Target.attachToTarget',{targetId,flatten:true},'')).sessionId
  await command('Page.enable');await command('Runtime.enable');await command('Network.enable')
  await command('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false})
  if(response) {
    intercept=true
    await command('Fetch.enable',{patterns:[{urlPattern:origin+'/config.js'},{urlPattern:origin+'/api/v1/embed/*'}]})
  }
  await goto(path)
  await until('!!document.querySelector(".connection.online")')
}
async function readyNewDoc() {
  await until('document.readyState==="complete" && !window.__qaOldDoc && !!document.querySelector(".connection.online")')
}
async function reload() {
  await js('window.__qaOldDoc=true');await command('Page.reload');await readyNewDoc()
}
async function pick(key) {
  await js('window.__qaOldDoc=true;(()=>{const s=document.querySelector(".sample-picker select");s.value='+JSON.stringify(key)+';s.dispatchEvent(new Event("change",{bubbles:true}));})()')
  await readyNewDoc()
}
async function typeInto(selector,value) {
  await js('(()=>{const x=document.querySelector('+JSON.stringify(selector)+'); x.value='+JSON.stringify(value)+';x.dispatchEvent(new Event("input",{bubbles:true}));})()')
}
async function ask(value) {await typeInto('textarea',value);await click('发送')}
async function snapshot() {
  return js('('+pageState.toString()+')()')
}
function pageState() {
  const all=(q,root=document)=>[...root.querySelectorAll(q)]
  const text=(q,root=document)=>root.querySelector(q)?.textContent.trim()||''
  const aside=document.querySelector('.companion')
  const rows=q=>all(q).map(r=>r.innerText.trim().replace(/\n+/g,' ')), values=q=>all(q).map(e=>e.textContent.trim())
  return {area:text('.area-line strong',aside),code:text('.code',aside),matter:text('.matter',aside),
    summary:all('.summary-list li',aside).map(e=>[text('span',e),text('b',e)]),
    release:text('.release',aside),source:text('.provenance dd:nth-of-type(2)',aside),
    refs:values('.companion .provenance details p'),condition:values('.fact-details li'),
    lastMaterials:[...document.querySelectorAll('.fact-materials')].at(-1)?all('.material-row',[...document.querySelectorAll('.fact-materials')].at(-1)).map(e=>[text('strong',e),text('small',e),text('b',e)]):[],
    notice:text('.side-notice',aside),active:all('a.entry-link').map(a=>({url:a.getAttribute('href'),target:a.target,rel:a.rel,referrer:a.referrerPolicy})),
    historyEntry:values('.fact-entry .fact-note'),questions:values('.user-line'),prompt:text('.prompt-box strong'),promptButtons:values('.prompt-box button'),
    inputs:all('input,select,textarea').map(x=>({type:x.type,label:x.getAttribute('aria-label')||x.placeholder||x.closest('label')?.textContent.trim()||''})),
    actionLabels:values('button,a').filter(s=>s),forms:document.forms.length,widgets:rows('.welcome h2,.interrupted'),
    latestAnswer:text('.turn:last-of-type .answer'),writable:!!document.querySelector('textarea:not([disabled])')}
}
const factsOf=s=>({area:s.area,code:s.code,matter:s.matter,summary:s.summary,release:s.release,source:s.source,refs:s.refs})
const regionName='云溪测试区', firstName='青川测试区'
const askNoHome='我想了解残疾人服务一件事，应在哪里办理？'
const formR3=[['费用报销申请表（样例）','原件 1 份'],['医疗费用清单（样例）','复印件 1 份']]
const formR4=[['费用明细补充表（样例）','原件 2 份'],['医疗费用清单（样例）','复印件 1 份']]
const fields=[], controlNames=[]
function auditControls(s) {fields.push(...s.inputs);controlNames.push(...s.actionLabels)}
async function atTop(name) {await js('document.querySelector(".feed").scrollTop=0');await sleep(90);await shot(name)}

try {
  await qa('01 首访医疗材料、条件原文、份数和出处',async()=>{
    await fresh('/sample.html')
    let s=await snapshot();auditControls(s)
    check('首访标有固定样例、匿名，无登录要求',await js('document.body.innerText.includes("固定样例") && document.body.innerText.includes("匿名导办") && document.querySelector(".connection").innerText.includes("样例会话")'),true)
    check('当前确认的地点/事项',[s.area,s.code,s.matter],[firstName,'区划代码 990101','就医费用报销一件事'])
    check('当前医疗两行的名称和份数',s.summary,formR3)
    check('左栏形式与必要性',s.lastMaterials,[['费用报销申请表（样例）','纸质原件 · 必需','原件 1 份'],['医疗费用清单（样例）','纸质复印件 · 必需','复印件 1 份']])
    check('发布版与来源',[s.release,s.source],['样例 R03','F1 合成事项库'])
    await js('document.querySelector(".companion .provenance summary").click()')
    check('展开后能看到当前材料对象及快照',await js('document.querySelector(".companion .provenance details").innerText.includes("F1-S03 · test-list_materials · 样例 R03")'),true)
    notes.medical=factsOf(s);await shot('01-medical-source.png')
    await click('查看办理条件');s=await snapshot();auditControls(s)
    const condition='在已发布实施点办理相应事项，具体适用条件由受理系统核对。'
    check('条件与夹具原文完全相同',s.condition,[condition])
    check('查询条件后同办理点原材料仍准确',s.summary,formR3)
    check('条件来源对应本版 get_scene',await js('document.querySelector(".fact-details .card-sources").textContent.includes("F1-S03 · test-get_scene · 样例 R03")'),true)
    await click('查看办理入口');s=await snapshot()
    check('样例指向对应已发布办理点，隔离新标签和来源',[...s.active],[{url:'https://example.invalid/zwfw-sample/medical-01',target:'_blank',rel:'noopener noreferrer',referrer:'no-referrer'}])
    const before=factsOf(s);await reload();const after=await snapshot()
    check('已完成多轮回放材料、办理点、条件、出处、入口一致',[factsOf(after),after.condition,after.active],[before,s.condition,s.active])
  })
  await qa('02 同题两版本按当前快照显示',async()=>{
    await fresh('/sample.html?case=medical')
    const r3=await snapshot()
    await pick('newer');const r4=await snapshot()
    check('同一问题',r4.questions,r3.questions)
    check('R04 改材料名及原件份数',[r4.release,r4.summary],['样例 R04',formR4])
    check('R04 全部依据指向 F1-S04，无 F1-S03',r4.refs.length>0&&r4.refs.every(x=>x.includes('F1-S04')&&!x.includes('F1-S03')),true)
    await js('document.querySelector(".companion .provenance summary").click()');await shot('02-medical-r04.png')
    await reload();check('R04 刷新后字段一致',factsOf(await snapshot()),factsOf(r4))
    await pick('medical');check('返回 R03 恢复本版字段及来源',factsOf(await snapshot()),factsOf(r3));notes.releases={r3:factsOf(r3),r4:factsOf(r4)}
  })
  await qa('03 残疾人服务首次使用、居住地澄清、切换两个办理点及已完成历史',async()=>{
    await fresh('/sample.html?case=clarify')
    let s=await snapshot();auditControls(s)
    check('首次使用欢迎、未选择区划、无入口',[s.widgets,s.area,s.active],[['您想咨询什么事项？'],'尚未确认',[]])
    await click('残疾人服务一件事');await until('!!document.querySelector(".prompt-box")');s=await snapshot();auditControls(s)
    check('仅列候选和澄清，未擅自确认办理地',[s.questions[0],s.area,s.prompt,s.active],[askNoHome,'尚未确认','请选择办理区划',[]])
    check('两个可选区划及确认前按钮状态',[s.promptButtons.includes(firstName),s.promptButtons.includes(regionName),await js('document.querySelector(".prompt-box .confirm").disabled')],[true,true,true])
    await click(regionName,'.prompt-box button');await click('确认选择')
    await until('document.querySelector(".companion .summary-list")?.innerText.includes("辅助服务申请说明")')
    const accepted=await snapshot()
    check('得到云溪的实施点和辅助材料',[accepted.area,accepted.code,accepted.summary],[regionName,'区划代码 990102',[['辅助服务申请说明（样例）','原件 1 份']]])
    await atTop('03-asked-before-refresh.png');await reload();const restored=await snapshot();await atTop('04-asked-after-refresh.png')
    notes.refresh={before:accepted.questions,after:restored.questions,factsEqual:JSON.stringify(factsOf(accepted))===JSON.stringify(factsOf(restored))}
    check('已完成轮次刷新后办理信息和来源逐字段一致',factsOf(restored),factsOf(accepted))
    check('刷新后保留群众实际提问原文',restored.questions,accepted.questions)
    await click('查看办理入口');const old=await snapshot()
    check('云溪只给 access-02 入口',old.active.map(x=>x.url),['https://example.invalid/zwfw-sample/access-02'])
    await click('切换');s=await snapshot();auditControls(s);await typeInto('.change-area input',firstName);await click('确认','.change-area button')
    await until('document.querySelector(".companion .code")?.innerText.includes("990101")')
    const changed=await snapshot()
    check('切换后原入口立即退出，旧入口成为历史文本',[changed.area,changed.code,changed.active,changed.historyEntry.includes('历史入口，请按当前办理点重新查询。')],[firstName,'区划代码 990101',[],true])
    await click('查看办理入口');const next=await snapshot()
    check('青川只给 access-01，不能点击云溪旧入口',next.active.map(x=>x.url),['https://example.invalid/zwfw-sample/access-01'])
    await reload();const second=await snapshot()
    check('换区后刷新，当前事实及当前有效入口保持一致',[factsOf(second),second.active],[factsOf(next),next.active])
    notes.points={before:old.active,after:next.active}
  })
  await qa('04 中断澄清的真实页面刷新与重新提问',async()=>{
    await fresh('/sample.html?case=clarify')
    await click('残疾人服务一件事');await until('!!document.querySelector(".prompt-box")');await reload()
    let s=await snapshot();auditControls(s)
    check('澄清中刷新，提示重问、无过期选项且还能输入',[s.widgets.some(x=>x.includes('重新提问')),s.prompt,s.active,s.writable],[true,'',[],true])
    check('中断历史不推断办理区划',s.area,'尚未确认')
    await shot('05-pending-reload.png')
    await ask('我住在青川测试区，想了解残疾人服务一件事。');await until('!!document.querySelector(".prompt-box")');s=await snapshot()
    check('明确只给居住地时仍须选择办理地区',[s.area,s.prompt],['尚未确认','请选择办理区划'])
    await click(firstName,'.prompt-box button');await click('确认选择')
    await until('document.querySelector(".companion .summary-list")?.innerText.includes("辅助服务")')
    check('能重新完成该轮', (await snapshot()).code,'区划代码 990101')
    await pick('pending');await reload();s=await snapshot()
    check('预置未完成样例刷新后不开放旧入口',[s.widgets.some(x=>x.includes('重新提问')),s.prompt,s.active],[true,'',[]])
  })
  await qa('05 原先可跳转后切入五类不可跳转状态',async()=>{
    const cases={suspended:'该办理点已暂停办理。',cancelled:'该办理点已取消办理。',noEntry:'所选渠道没有已发布的办理入口。',noMatch:'本次查询范围内没有匹配的已发布事项。',down:'上游暂时无法查询，请稍后重试。'}
    notes.boundaries={}
    for(const [key,reason] of Object.entries(cases)){
      await fresh('/sample.html?case=medical');await click('查看办理入口')
      check(key+' 初始入口可见',(await snapshot()).active.length,1)
      const ids=async()=>(await command('Target.getTargets',{},'')).targetInfos.filter(x=>x.type==='page').map(x=>x.targetId).sort()
      const before=await ids();await pick(key);let s=await snapshot();auditControls(s)
      check(key+' 显示该原因且全部网办地址已撤下',[s.notice,s.active.length,await js('document.querySelectorAll("a[href]").length')],[reason,0,0])
      check(key+' 没有打开新标签',await ids(),before)
      await reload();s=await snapshot()
      check(key+' 刷新后仍不给错误入口',[s.notice,s.active.length],[reason,0])
      notes.boundaries[key]={notice:s.notice,links:s.active.length}
      if(key==='down')await shot('06-upstream-unavailable.png')
    }
  })
  await qa('06 欢迎页上显示的医疗快捷入口',async()=>{
    await fresh('/sample.html?case=clarify');await click('就医费用报销一件事');await until('!!document.querySelector(".turn .answer")')
    const s=await snapshot();notes.shortcut={query:s.questions[0],answer:s.latestAnswer,buttons:s.actionLabels}
    check('从欢迎页所列医疗快捷入口可开始事项查询或地区澄清',Boolean(s.prompt||s.matter||s.summary.length),true)
    if(!s.prompt&&!s.matter)await shot('07-welcome-medical-choice.png')
  })
  await qa('07 医疗样例中的办理区划切换控件',async()=>{
    await fresh('/sample.html?case=medical');await click('切换');await typeInto('.change-area input',regionName);await click('确认','.change-area button');await until('document.querySelector(".turn:last-of-type .answer")?.innerText.length>0 && document.querySelectorAll(".turn").length>1')
    const s=await snapshot();notes.medicalAreaChange={question:s.questions.at(-1),answer:s.latestAnswer,area:s.area,notice:s.notice,materialCount:s.summary.length,links:s.active.length}
    check('切区后旧材料和入口已撤下',[s.summary,s.active],[[],[]])
    check('可见切换控件对已知样例地区给结果、澄清或可核对的无匹配原因',Boolean(s.area===regionName||s.prompt||s.notice.includes('匹配')),true)
  })
  notes.sampleHTTP=[...new Set(httpEvents.filter(x=>x.path.startsWith('/api/')||x.method!=='GET'||x.origin!==origin).map(x=>x.method+' '+x.origin+x.path))]
  await qa('08 固定页面的身份、附件、申报边界',async()=>{
    const inventory=[...new Set(fields.map(x=>x.type+' '+x.label))]
    notes.controls=inventory
    const disallowed=inventory.filter(x=>/^(?:file|password|tel|email) |身份证|上传附件|姓名|手机号|申报金额/.test(x))
    check('本地样例各状态无身份和申报表单或附件输入',disallowed,[])
    check('没有草稿、申报、提交业务、办理动作、个人办件操作',controlNames.filter(x=>/上传|预检|核验身份|草稿|提交申报|申请办理|查询进度|个人办件/.test(x)),[])
    check('固定样例无 API 请求、非 GET 或跨来源请求',notes.sampleHTTP,[])
  })
  const search=()=>wire('search_handleable',{candidates:[knownPoint]})
  const normalFacts=()=>[search(),testMats('辅助服务材料甲',1,'回归 R03')]
  await qa('09 同一候选和材料下区分明确办理地与居住地',async()=>{
    notes.regionPairs=[]
    const qs=['我住在青川测试区，但要在云溪测试区办理残疾人服务一件事，需要什么材料？','我住在青川测试区但要在云溪测试区办理残疾人服务一件事，需要什么材料？']
    for(const [i,q] of qs.entries()){
      await fresh('/index.html',{id:'region-'+i,facts:normalFacts});await ask(q);await until('!!document.querySelector(".turn:last-of-type .point-row") && !!document.querySelector(".composer textarea:not(:disabled)")')
      const s=await snapshot()
      notes.regionPairs.push({question:q,returnedPoint:'access-02',returnedRegion:'990102',returnedMaterial:'辅助服务材料甲',area:s.area,summary:s.summary,notice:s.notice})
      check('问法 '+(i+1)+' 在唯一候选时能确认群众明确给出的办理地',[s.area,s.code,s.summary],[regionName,'区划代码 990102',[['辅助服务材料甲','原件 1 份']]])
      await atTop(i?'09-region-no-comma.png':'08-region-with-comma.png')
    }
  })
  await qa('10 同一会话连续发布版本变化、办理点不一致',async()=>{
    await fresh('/index.html',{id:'same-chat',facts:(q,n)=>n===1?[...normalFacts(),testEntry()]:n===2?[testMats('辅助服务材料乙',2,'回归 R04')]:[testMats('其他办理点材料',9,'回归 R04','990102','access-99')]})
    await ask('我在云溪测试区办理残疾人服务一件事，需要什么材料？');await until('!!document.querySelector("a.entry-link")')
    let s=await snapshot();check('R03 显示当前版本和当前链接',[s.release,s.summary,s.active.length],['回归 R03',[['辅助服务材料甲','原件 1 份']],1])
    await click('查看材料清单');await until('document.querySelector(".companion .release")?.innerText==="回归 R04"');s=await snapshot()
    check('R04 仅显示新材料、当前发布版、当前快照，旧链接已撤下',[s.summary,s.active,s.refs.every(x=>x.includes('REG-S04'))],[[['辅助服务材料乙','原件 2 份']],[],true])
    await click('查看材料清单');await until('!!document.querySelector(".companion .side-notice")')
    s=await snapshot();check('同区不同点的材料被撤下，说明无法核对且无办理入口',[s.summary,s.active,s.notice],[[],[],'材料结果与当前办理点无法核对，请重新查询。']);notes.wrongPoint=s.notice
  })
  await qa('11 本地结构化澄清仅接受事项或区划，核对申报数据边界',async()=>{
    const variants=[
      ['id','请确认办理地区和身份证号。',undefined],
      ['file','请确认办理区划。',[{name:'file',label:'附件',type:'text',required:true}]],
      ['amount','请确认办理地区，并填写本次申请报销的金额。',undefined]
    ]
    notes.formPrompts=[]
    for (const [id,question,fields] of variants) {
      const response={id:'field-'+id,prompt:{question,...(fields?{fields}:{})}}
      await fresh('/index.html',response);await ask('想了解就医费用报销一件事的办理地区。');await until('!!document.querySelector(".prompt-box,.fact-notice")')
      const s=await snapshot();const form=await js('!!document.querySelector(".prompt-box input:not([disabled]),.prompt-box select:not([disabled])")')
      notes.formPrompts.push({id,question,rendered:s.prompt,editable:form,promptReplies:contractCalls.filter(x=>x.case===response.id&&x.path.includes('/prompts/')).length})
      check(id+' 申报资料/身份/附件提示被拒绝，不显示输入栏',[s.prompt,form],['',false])
      if(id==='amount'&&form)await shot('10-mixed-amount-prompt.png')
    }
  })
  await qa('12 隔离会话脚本自身和请求范围',async()=>{
    check('未填写、未回传任何限制字段',contractCalls.filter(x=>x.path.includes('/prompts/')).length,0)
    check('浏览器应用范围没有访问本机预览之外的地址',httpEvents.filter(x=>x.origin!==origin),[])
    check('运行期异常',errors,[])
  })
  const report={browser:(await command('Browser.getVersion',{},'')).product,viewport:[1440,900],scope:'独立无头浏览器、本机固定样例与合成协议响应',groups:results,notes,syntheticRoutes:contractCalls}
  await writeFile(join(output,'extended.json'),JSON.stringify(report,null,2)+'\n')
  if(results.some(g=>g.runnerError))process.exitCode=2
  else if(results.some(g=>g.assertions.some(x=>!x.ok)))process.exitCode=1
} finally {
  await command('Browser.close',{},'').catch(()=>{})
  await exited
  await rm(profile,{recursive:true,force:true})
}
