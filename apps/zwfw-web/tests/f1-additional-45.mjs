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
    else if(path.startsWith('/sessions/qa/prompts/')) { fixture.reply=JSON.parse(request.postData); body={success:true,resumed:false} }
    else if(path==='/agent-chat/qa') {
      const query=JSON.parse(request.postData).query
      const events=[{response_type:'agent_query',assistant_message_id:'m'+(++wireNum)}]
      if(fixture.beforeChat) await fixture.beforeChat(query)
      if(fixture.prompt) {
        if(fixture.prior) events.push(...fixture.prior)
        const prompt={kind:'ask_user',pending_id:'q'+wireNum,request:fixture.prompt}
        events.push({response_type:'agent_prompt_required',data:prompt},
          {response_type:'run_suspended',data:{pending_id:prompt.pending_id}},
          {response_type:'complete',done:true,data:{suspended:{pending_id:prompt.pending_id}}})
      } else {
        fixture.round=(fixture.round||0)+1
        events.push(...fixture.facts(query,fixture.round),{response_type:'answer',content:fixture.answer?.(fixture.round) ?? '已返回本地固定查询结果。'},{response_type:'complete',done:true})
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


const pointA={...knownPoint,objectId:'access-01',handlingPointId:'access-01',region:{name:firstName,code:'990101'}}
const candidates=(ids=[knownPoint,pointA])=>wire('search_handleable',{candidates:ids},'回归 R03','')
const waitData=()=>until('!!document.querySelector(".turn:last-of-type .point-row") && document.querySelector(".composer").getAttribute("aria-busy")==="false"')
try {
  await qa('可信候选上的混合澄清仅向原生契约回传合法选择',async()=>{
    const variants=[
      ['amount','请确认办理地区，并填写本次申请报销的金额。',{}, {text:regionName}],
      ['id','请选择办理区划以及身份证号。',{options:[regionName,firstName,'填写证件'],allow_free_text:true},{selected:[regionName]}],
      ['file','请选择办理区划并上传附件。',{fields:[{name:'region',label:'办理区划',type:'select',options:[regionName,firstName],required:true},{name:'attachment',label:'附件',type:'text'}]},{values:{region:regionName}}]
    ]
    for(const [id,question,shape,expected] of variants) {
      const f={id,prompt:{question,...shape},prior:[candidates()]}
      await fresh('/index.html',f);await ask('想咨询残疾人服务一件事。');await until('!!document.querySelector(".prompt-box")')
      const controls=await js('(()=>{const f=document.querySelector(".prompt-box");return [f.innerText,f.querySelectorAll("input,textarea").length,[...f.querySelectorAll("select")].map(x=>[...x.options].map(o=>o.value))]})()')
      check(id+' 不展示混合申报指令',/金额|身份证|证件|附件|上传|报销|申报/.test(controls[0]),false)
      check(id+' 无申报文本或文件输入',controls[1],0)
      if(id==='file'){
        check('只显示公布的区划选项',controls[2],[['',regionName,firstName]])
        await js('(()=>{const s=document.querySelector(".prompt-box select");s.value="云溪测试区";s.dispatchEvent(new Event("change",{bubbles:true}))})()')
      } else await click(regionName,'.prompt-box button')
      if(id==='amount')await shot('01-sanitized-choices.png')
      await click('确认选择')
      for(let i=0;i<40&&!f.reply;i++)await sleep(30)
      check(id+' 实际请求体仅有办理地区',f.reply,{kind:'ask_user',response:expected})
      notes[id]={labels:controls[0],body:f.reply}
    }
  })
  await qa('含否定、仅居住地、未确定、多候选时仍保留澄清',async()=>{
    for(const [id,query,expected] of [
      ['positive','我不在青川测试区办理，而在云溪测试区办理残疾人服务一件事。',regionName],
      ['residence','我住在青川测试区，想了解残疾人服务一件事。','尚未确认'],
      ['negated','我不在云溪测试区办理残疾人服务一件事。','尚未确认'],
      ['uncertain','我还没决定是否在云溪测试区办理残疾人服务一件事。','尚未确认'],
      ['alternate','我在云溪测试区办理，或者在青川测试区办理残疾人服务一件事。','尚未确认']
    ]) {
      await fresh('/index.html',{id,facts:()=>[candidates(),testMats('回归材料',1,'回归 R03')]});await ask(query);await waitData()
      const s=await snapshot()
      check(id+' 办理区划',s.area,expected)
      check(id+' 仅已确认办理点提供材料',s.summary.length,expected===regionName?1:0)
      check(id+' 无自动开放的网办入口',s.active.length,0)
      if(expected==='尚未确认')check(id+' 仍可选择公布的办理点',await js('document.querySelectorAll(".turn:last-of-type .point-row button:not([disabled])").length'),2)
      if(id==='uncertain')await shot('02-unconfirmed-candidates.png')
    }
  })
  await qa('请求期间切区控件及已打开编辑器均阻止切换',async()=>{
    const f={id:'inflight',facts:(_q,n)=>n===1?[candidates([knownPoint]),testMats('旧材料',1,'回归 R03'),testEntry()]:[candidates([knownPoint]),testMats('本次材料',2,'回归 R04')]}
    await fresh('/index.html',f);await ask('我在云溪测试区办理残疾人服务一件事，需要什么材料？')
    await until('!!document.querySelector("a.entry-link")')
    async function hold(openEditor) {
      let release
      f.beforeChat=async()=>await new Promise(r=>{release=r})
      if(openEditor){await click('切换');await typeInto('.change-area input',firstName)}
      const prev=contractCalls.filter(x=>x.case==='inflight'&&x.path==='/agent-chat/qa').length
      await click('查看材料清单')
      for(let i=0;i<40&&!release;i++)await sleep(30)
      if(!release)throw Error('未观察到待返回的工具请求')
      try {
        const sel=openEditor?'.change-area button':'.area-line button'
        check('查询期间 '+sel+' 禁用',await js('document.querySelector('+JSON.stringify(sel)+').disabled'),true)
        await js('document.querySelector('+JSON.stringify(sel)+').click()')
        check('禁用控件点击无新查询',contractCalls.filter(x=>x.case==='inflight'&&x.path==='/agent-chat/qa').length,prev+1)
        check('等待中当前区划仍为原点且旧入口清退',[(await snapshot()).area,(await snapshot()).active.length],[regionName,0])
        if(openEditor)await shot('03-pending-switch-disabled.png')
      } finally {release();f.beforeChat=undefined}
      await until('document.querySelector(".composer").getAttribute("aria-busy") === "false"')
      const end=await snapshot()
      check('迟到响应只展示原申请办理点的本次结果',[end.area,end.summary,end.active],[regionName,[['本次材料','原件 2 份']],[]])
    }
    await hold(false);await hold(true)
  })
  await qa('对应样例入口、缺少组合及历史原话连续刷新',async()=>{
    await fresh('/sample.html?case=clarify')
    await click('就医费用报销一件事');await until('document.querySelector(".companion .matter")?.textContent.includes("就医")')
    check('医疗快捷入口切换到明确标注的医疗固定样例',await js('[new URL(location.href).searchParams.get("case"),document.querySelector(".sample-picker select").value,document.querySelector(".sample-picker span").textContent]'),['medical','medical','固定样例'])
    await click('查看办理入口');await click('切换');await typeInto('.change-area input',regionName);await click('确认','.change-area button')
    await until('document.querySelector(".turn:last-of-type .answer")?.textContent.includes("没有这个事项的固定样例")')
    const after=await snapshot();await reload();const restored=await snapshot()
    check('无该固定样例时无旧材料、旧入口',[after.summary,after.active,restored.summary,restored.active],[[],[],[],[]])
    check('无样例提示及群众原话刷新一致',[restored.questions,restored.notice,restored.latestAnswer],[after.questions,after.notice,after.latestAnswer])
    await shot('04-no-medical-in-this-area.png')
    await fresh('/sample.html?case=clarify');await click('残疾人服务一件事');await click(regionName,'.prompt-box button');await click('确认选择')
    await until('!!document.querySelector(".companion .summary-list")')
    await click('查看办理条件');await click('查看办理入口');await click('切换');await typeInto('.change-area input',firstName);await click('确认','.change-area button')
    const before=await snapshot();await reload();const afterSwitch=await snapshot()
    check('多轮已发原话和顺序与刷新前一致',afterSwitch.questions,before.questions)
    check('刷新无凭空增加的居住地陈述',afterSwitch.questions.some(q=>q.includes('住在')),false)
    check('换区已完成历史的事实、材料、来源一致',factsOf(afterSwitch),factsOf(before))
    await atTop('05-original-question-after-reload.png')
    notes.questions=afterSwitch.questions
  })
  await qa('模拟上游暂不可用，保留区划，按钮重发原话并取得新材料',async()=>{
    const inputs=[]
    const failure=wire('list_materials',{})
    failure.data.structured_content.status='unavailable'
    await fresh('/index.html',{id:'retry-published-material',facts:(query,round)=>{
      inputs.push(query)
      return [candidates([knownPoint]),round===1?failure:testMats('重查材料',2,'回归 R03')]
    }})
    const q='我在云溪测试区办理残疾人服务一件事，要带哪些材料？'
    await ask(q)
    await until('!!document.querySelector(".retry-query")')
    let s=await snapshot()
    check('上游返回不可用时保留已确认地',[s.area,s.summary,s.active],[regionName,[],[]])
    check('显示可重试原因',s.notice.includes('上游暂时无法查询'),true)
    await click('重新查询')
    await until('!!document.querySelector(".companion .summary-list li")')
    s=await snapshot()
    check('重试仅发送一次原话',inputs,[q,q])
    check('显示重查材料和份数',[s.area,s.summary],[regionName,[['重查材料','原件 2 份']]])
  })
  await qa('已发布情形卡仅在可选择时暂停输入，故障后可以直接改口',async()=>{
    const nodes=[
      {objectId:knownPoint.objectId,objectType:'scene_implementation',name:knownPoint.name,region:otherArea,status:'active'},
      ...[['tree','guide_tree','情形树'],['q','guide_question','您需要选择哪项？'],['o','guide_option','是'],
        ['a','guide_outcome','测试情形甲'],['b','guide_outcome','测试情形乙']].map(([objectId,objectType,name])=>({objectId,objectType,name})),
    ]
    const edges=[[knownPoint.objectId,'tree','uses_tree'],['q','tree','question_of_tree'],['q','o','has_option'],
      ['a','o','from_option'],['b','o','from_option']].map(([from,to,type])=>({from,to,type}))
    const graph=wire('query_ontology_graph',{centerId:'q',depth:2,truncated:false,nodes,edges})
    const failure=wire('list_materials',{})
    failure.data.structured_content.status='unavailable'
    const inputs=[]
    await fresh('/index.html',{id:'ordinary-dialogue-with-graph',
      facts:()=>[candidates([knownPoint]),graph],
      answer:()=>'<guide_reply>这里同时有测试情形甲、测试情形乙。先说说您想办成什么事。</guide_reply>'})
    await ask('我在云溪测试区办理残疾人服务一件事。')
    await until('document.querySelector(".turn:last-of-type .answer")?.innerText.includes("想办成什么事")')
    check('普通答复即使写到两个发布名称也可自由输入',
      await js('[!!document.querySelector(".situation-choice"),document.querySelector(".composer textarea").disabled]'),[false,false])
    const f={id:'published-situation-choice',facts:(q,round)=>{inputs.push(q);return round===1?[candidates([knownPoint]),graph]:[failure]},
      answer:round=>round===1?'<guide_reply question="q">您要选择测试情形甲还是测试情形乙？</guide_reply>':'暂时无法查询。'}
    await fresh('/index.html',f)
    await ask('我在云溪测试区办理残疾人服务一件事，想选办理情形。')
    await until('!!document.querySelector(".situation-choice")')
    const composer='document.querySelector(".composer textarea")'
    check('情形卡只呈现本问题的两个已发布结果',await js('[...document.querySelectorAll(".situation-choice .choices button")].map(e=>e.textContent)'),['测试情形甲','测试情形乙'])
    check('可选时文本输入和发送均禁用',await js('['+composer+'.disabled,document.querySelector(".composer button[type=submit]").disabled]'),[true,true])
    let release
    const held=new Promise(resolve=>{release=resolve})
    f.beforeChat=()=>held
    try {
      await click('测试情形乙','.situation-choice button')
      await until('document.querySelector(".composer").getAttribute("aria-busy")==="true" && !'+composer+'.disabled')
      await typeInto('.composer textarea','我想改问其他业务')
      check('等待材料时恢复打字并保留原地',[(await snapshot()).area,await js(composer+'.value')],[regionName,'我想改问其他业务'])
    } finally {release?.();f.beforeChat=undefined}
    await until('!!document.querySelector(".retry-query")')
    check('失败后仍可自由发送且没有旧材料',await js('['+composer+'.disabled,document.querySelector(".composer button[type=submit]").disabled,!!document.querySelector(".situation-choice"),document.querySelectorAll(".companion .summary-list li").length]'),[false,false,false,0])
    check('选择只发送一条明确的自然语言意图',inputs.slice(1),['我选择“测试情形乙”，请查询这一情形的材料。'])
  })
  await qa('请求与浏览器执行范围',async()=>{
    check('全部观察到的请求都只到本机预览',httpEvents.filter(x=>x.origin!==origin),[])
    check('浏览器执行异常',errors,[])
  })
  const report={browser:(await command('Browser.getVersion',{},'')).product,viewport:[1440,900],groups:results,notes}
  await writeFile(join(output,'extra.json'),JSON.stringify(report,null,2)+'\n')
  if(results.some(g=>g.runnerError))process.exitCode=2
  else if(results.some(g=>g.assertions.some(x=>!x.ok)))process.exitCode=1
} finally {
  await command('Browser.close',{},'').catch(()=>{});await exited;await rm(profile,{recursive:true,force:true})
}
