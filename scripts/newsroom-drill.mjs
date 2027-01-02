import process from 'node:process'
import console from 'node:console'
import {spawn} from 'node:child_process'
import {mkdtemp,writeFile,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import mongoose from 'mongoose'
import express from 'express'
import {chromium} from 'playwright-core'

const dir=await mkdtemp(join(tmpdir(),'cms-drill-'))
const port=30000+Math.floor(Math.random()*20000)
const mongo=spawn('mongod',['--dbpath',dir,'--port',String(port),'--bind_ip','127.0.0.1','--wiredTigerCacheSizeGB','0.25'],{windowsHide:true,stdio:'ignore'})
const uri='mongodb://127.0.0.1:'+port+'/drill'
Object.assign(process.env,{MONGODB_URI:uri,VITEST:'true',DEMO_MODE:'true',NODE_ENV:'test',SESSION_SECRET:randomUUID(),DOTENV_CONFIG_PATH:join(dir,'empty')})
let browser,server
try{
 await mongoose.connect(uri,{serverSelectionTimeoutMS:15000})
 const {app}=await import('../server/index.ts')
 const {seedDemo}=await import('../server/seed.ts')
 const {restoreNewsroom}=await import('../server/newsroom.ts')
 await seedDemo();await restoreNewsroom()
 app.use(express.static('dist'))
 app.use((q,s)=>s.sendFile(resolve('dist/index.html')))
 server=app.listen(0,'127.0.0.1')
 await once(server,'listening')
 const root='http://127.0.0.1:'+server.address().port
 browser=await chromium.launch({channel:'chrome',headless:true})
 const page=await browser.newPage()
 page.setDefaultTimeout(8500)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',route=>route.request().url().startsWith(root+'/')?route.continue():route.abort())
 const api=async(path,data,status=200)=>{
  const response=await page.request.fetch(root+'/api/'+path,{method:data?'POST':'GET',data})
  assert.equal(response.status(),status,path+' '+response.status())
  return status===200?response.json():null
 }
 await page.goto(root)
 const button=name=>page.getByRole('button',{name,exact:true})
 await button('Privacy Policy').click()
 await page.getByRole('dialog').getByText('Cookie Settings',{exact:true}).click()
 await page.getByRole('checkbox').uncheck()
 await button('Save settings').click()
 await page.setViewportSize({width:375,height:667})
 await page.reload()
 await button('Load Google sign-in').waitFor()
 assert.equal(await page.locator('#mbi-google-identity').count(),0)
 await button('Cookie Settings').click()
 assert.equal(await page.getByRole('checkbox').isChecked(),false)
 assert.ok(await page.getByRole('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth))
 await page.keyboard.press('Escape')
 await page.setViewportSize({width:1280,height:800})
 console.log('Privacy policy, mobile dialog and persistent sign-in preference passed')
 const {user}=await api('auth/demo',{email:'ivo@example.test'})
 await page.goto(root)
 const input=page.getByLabel('Username',{exact:true})
 const save=button('Save username')
 await input.waitFor()
 assert.ok(await save.isDisabled())
 await input.fill('_invalid')
 assert.ok(await save.isDisabled())
 await input.fill('Matthew.Editor')
 assert.ok(await save.isEnabled())
 await page.waitForFunction(()=>{const style=globalThis.getComputedStyle(globalThis.document.querySelector('.save-username'));return style.backgroundColor==='rgb(8, 115, 88)' && style.boxShadow!=='none'})
 await input.fill('drilladmin')
 await page.getByText('Save username',{exact:true}).click()
 await page.getByRole('link',{name:/MIS admin/i}).click()
 await page.getByText('Security and audit',{exact:true}).waitFor()
 await page.getByText(/Unexpired sessions/).click()
 await page.getByText('Sign out all devices').first().waitFor()
 console.log('Chrome onboarding, admin and session list passed')
 const {ingest}=await import('../server/ingestion.ts')
 const {ReporterProfile}=await import('../server/models.ts')
 const [sender,other]=await ReporterProfile.find().select('email name').lean()
 const send=(threadId,body,author=sender)=>ingest({messageId:randomUUID(),threadId,subject:'Upcoming briefing',sender:{email:author.email,name:author.name},body,receivedAt:new Date().toISOString(),attachments:[]})
 const brief={messageId:randomUUID(),threadId:'brief',subject:'Upcoming briefing',sender:{email:sender.email,name:sender.name},body:'Story type: Advisory\n\nPreliminary schedule',receivedAt:new Date().toISOString(),attachments:[]}
 assert.equal((await ingest(brief)).watchAdvisory,true)
 assert.equal((await ingest(brief)).watchAdvisory,true)
 await page.goto(root+'/advisories')
 const advisoryBadge=page.locator('nav a[href="/advisories"] .workspace-count')
 await advisoryBadge.waitFor()
 assert.equal(await advisoryBadge.textContent(),'1')
 await page.locator('.notification-trigger').click()
 await button('Mark all read').click()
 await advisoryBadge.waitFor({state:'hidden'})
 assert.equal(await page.locator('.notification-trigger b, nav .workspace-count').count(),0)
 await page.locator('.notification-trigger').click()
 await page.getByText('Upcoming briefing').click()
 const headline=page.getByLabel('Headline',{exact:true})
 await headline.fill('Mandatory digital reporting system aims to streamline global shipping operations')
 for(const width of [1280,375]){
   await page.setViewportSize({width,height:800})
   await page.waitForFunction(()=>{
     const h=document.querySelector('.headline-input')
     return h.scrollWidth<=h.clientWidth && h.scrollHeight<=h.clientHeight && h.clientHeight>60
   })
   assert.ok(await page.locator('.desk-filter input').evaluate(el=>{
     const select=document.querySelector('.meta-panel select')
     return el.offsetWidth===select.offsetWidth && Math.abs(el.offsetHeight-select.offsetHeight)<=2
   }))
 }
 await page.setViewportSize({width:1280,height:800})
 await headline.fill('Upcoming briefing')
 await page.getByLabel('Reserved page').fill('A3')
 await page.getByLabel('Full story expected').fill('2020-01-01T15:00')
 const reviewSaved=page.waitForResponse(r=>r.request().method()==='PATCH'&&r.url().includes('/stories/'))
 await button('Review and await full story').click()
 const reviewed=await reviewSaved
 assert.equal(reviewed.status(),200,await reviewed.text())
 const item=await reviewed.json()
 assert.equal(item.advisoryState,'Awaiting')
 const endpoint='stories/'+item.id
 await api(endpoint+'/transition',{stage:'Pending Desk Assignment'},409)
 const denied=await page.request.patch(root+'/api/'+endpoint,{data:{sendToLayout:true,layoutArtist:user.id,expectedVersion:item.versions}})
 assert.equal(denied.status(),409)
 await send('brief','Ordinary reply')
 await send('brief','Story type: Full Story\nWrong sender',other)
 assert.equal((await api(endpoint)).storyType,'Advisory')
 await page.goto(root+'/advisories')
 await page.locator('.advisory-label').getByText('Overdue').or(page.locator('.advisory-label[data-late=true]')).first().waitFor()
 await send('brief','Story type: Full Story\n\nComplete coverage')
 const full=await api(endpoint)
 assert.equal(full.stage,'Received')
 assert.equal(full.body,'Complete coverage')
 assert.equal(full.editorId,item.editorId)
 assert.equal(full.reservedPage,'A3')
 assert.equal(full.expectedAt,'2020-01-01T07:00:00.000Z')
 assert.ok(full.originalAdvisory.includes('Preliminary schedule'))
 assert.equal(full.id,item.id)
 assert.equal(full.sourceSubmission.body,brief.body)
 assert.equal(full.category,item.category)
 assert.equal((await ingest(brief)).watchAdvisory,false)
 assert.ok((await api(endpoint+'/timeline')).some(event=>event.reason==='Advisory converted to full story'))
 assert.ok((await api('notifications')).some(n=>n.message.includes(item.id)&&n.message.includes('Full story received')))
 await button('Refresh').click()
 await page.locator('.advisory-label').getByText('Full Story Received').or(page.locator('.advisory-label',{hasText:'Full Story Received'})).first().waitFor()
 await send('cancel','Story type: Advisory\nCancelled meeting')
 const pending=(await api('stories?advisories=only')).items.find(x=>x.storyType==='Advisory')
 const cancel=await page.request.patch(root+'/api/stories/'+pending.id,{data:{advisoryAction:'Cancelled',expectedVersion:pending.versions}})
 assert.equal(cancel.status(),200)
 await send('cancel','Story type: Full Story\nLate coverage')
 assert.equal((await api('stories/'+pending.id)).advisoryState,'Cancelled')
 console.log('Advisory desk, review, deadline, handoff lock, conversion and cancellation passed')
 await page.goto(root+'/board')
 await page.getByRole('heading',{name:'Exceptions'}).waitFor()
 assert.equal(await page.locator('[aria-label="Production stages"] .lane').count(),9)
 assert.equal(await page.locator('[aria-label="Workflow exceptions"] .lane').count(),4)
 await page.goto(root+'/submissions')
 await page.getByLabel('Workflow stage').selectOption({label:'For Review'})
 await page.getByText('Port congestion eases as holiday cargo clears',{exact:true}).first().waitFor()
 const review=await api('stories?workflow=For%20Review')
 assert.deepEqual(review.items.map(item=>item.stage),['Desk Review'])
 console.log('Production board, exception lanes and grouped filter passed')
 const path='stories/ST-1037/layout-outputs'
 const file={name:'drill.pdf',driveId:'isolated-test',mimeType:'application/pdf'}
 await api(path,{...file,kind:'final'},409)
 await api('stories/ST-1034/transition',{stage:'Published / Archived'},409)
 for(const kind of ['proof','final']){
   await api(path,{...file,kind},201)
   const [out]=await api(path)
   await api('layout-outputs/'+out._id+'/decision',{approved:true})
 }
 await page.goto(root+'/stories/ST-1037')
 await page.getByRole('button',{name:'Mark as published'}).click()
 const published=page.waitForResponse(r=>r.url().endsWith('/transition'))
 await page.getByRole('button',{name:'Mark as published'}).last().click()
 assert.equal((await published).status(),200)
 assert.equal((await api('stories/ST-1037')).stage,'Published / Archived')
 console.log('Proof, final, publication and missing approval checks passed')
 await api('security/'+user.id+'/revoke',{},204)
 await api('auth/me',undefined,401)
 assert.deepEqual(errors,[])
 const db=mongoose.connection.db
 const restore=db.client.db('restore')
 const E=mongoose.mongo.BSON.EJSON
 let count=0
 for(const c of await db.collections()){
   if(c.collectionName.startsWith('system.')||c.collectionName==='loginsessions')continue
   const docs=await c.find().sort({_id:1}).toArray()
   if(!docs.length)continue
   const file=join(dir,c.collectionName+'.json')
   await writeFile(file,E.stringify(docs,{relaxed:false}))
   const dest=restore.collection(c.collectionName)
   await dest.insertMany(E.parse(await readFile(file,'utf8'),{relaxed:false}))
   assert.equal(E.stringify(await dest.find().sort({_id:1}).toArray(),{relaxed:false}),await readFile(file,'utf8'))
   count+=docs.length
 }
 console.log('Session revocation and isolated data restore passed:',count,'documents')
}finally{
 await browser?.close()
 server?.close()
 await mongoose.disconnect()
 mongo.kill()
}
