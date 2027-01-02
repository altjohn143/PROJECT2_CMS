/** MBI CMS Gmail ingestion. Inactive until an owner installs a trigger. */
const REQUIRED = ['API_URL','INGESTION_SHARED_SECRET','SUBMISSION_LABEL','APPROVED_SENDERS','DRIVE_FOLDER_ID'];
function config_(){const p=PropertiesService.getScriptProperties();const c={};REQUIRED.forEach(k=>c[k]=p.getProperty(k));if(Object.values(c).some(v=>!v))throw new Error('Missing Script Property. See apps-script/README.md.');c.ALLOWED=c.APPROVED_SENDERS.split(',').map(v=>v.trim().toLowerCase()).filter(Boolean);c.PROCESSED_LABEL=p.getProperty('PROCESSED_LABEL')||'MBI_PROCESSED';c.BATCH_SIZE=Math.min(5,Math.max(1,Number(p.getProperty('BATCH_SIZE')||3)));return c}
function installFiveMinuteTrigger(){removeTriggers();ScriptApp.newTrigger('syncSubmissions').timeBased().everyMinutes(5).create()}
function removeTriggers(){ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='syncSubmissions').forEach(t=>ScriptApp.deleteTrigger(t))}
function setupDriveFolder(){const c=config_();if(c.DRIVE_FOLDER_ID!=='CREATE_ONCE')return c.DRIVE_FOLDER_ID;const f=DriveApp.createFolder('MBI_CMS');PropertiesService.getScriptProperties().setProperty('DRIVE_FOLDER_ID',f.getId());return f.getId()}
function syncSubmissions(){const lock=LockService.getScriptLock();if(!lock.tryLock(1000))return;try{const c=config_();if(!GmailApp.getUserLabelByName(c.SUBMISSION_LABEL))throw new Error('Submission label not found. No mail was read.');const processed=GmailApp.getUserLabelByName(c.PROCESSED_LABEL)||GmailApp.createLabel(c.PROCESSED_LABEL);const query='label:"'+c.SUBMISSION_LABEL+'" -label:"'+c.PROCESSED_LABEL+'"';const threads=GmailApp.search(query,0,c.BATCH_SIZE);threads.forEach(t=>{t.getMessages().forEach(m=>processMessage_(m,c));t.addLabel(processed)});checkAdvisoryReplies_(c)}finally{lock.releaseLock()}}
function processMessage_(m,c){const id=m.getId(), key='processed:'+id, p=PropertiesService.getScriptProperties();if(p.getProperty(key))return;const sender=parseSender_(m.getFrom());if(!c.ALLOWED.includes(sender.email)){p.setProperty(key,'skipped-unapproved');return}const folder=DriveApp.getFolderById(c.DRIVE_FOLDER_ID);const subfolder=getOrCreate_(folder,submissionFolderName_(sender,m.getDate(),id));const attachments=m.getAttachments({includeInlineImages:false,includeAttachments:true}).filter(a=>isAllowed_(a));const files=attachments.map((a,i)=>{const file=getOrCreateFile_(subfolder,id+'-'+i+'-'+a.getName(),a);return {sourceAttachmentId:id+':'+i,name:a.getName(),mimeType:a.getContentType(),bytes:a.getBytes().length,kind:kind_(a.getContentType(),a.getName()),driveId:file.getId(),accessStatus:'pending'}}).concat(driveLinkAttachments_(m.getPlainBody(),id));const payload={messageId:id,threadId:m.getThread().getId(),sender,subject:m.getSubject()||'(no subject)',body:m.getPlainBody(),receivedAt:m.getDate().toISOString(),attachments:files};
  // Keep signed JSON ASCII-only in transit. JSON.parse restores the original text.
  const raw = JSON.stringify(payload).replace(/[^\x00-\x7f]/g, function(ch) {
    return '\\u' + ('0000' + ch.charCodeAt(0).toString(16)).slice(-4);
  });
  const timestamp = String(Date.now());
  const signature = Utilities.computeHmacSha256Signature(
    timestamp + '.' + raw, c.INGESTION_SHARED_SECRET, Utilities.Charset.UTF_8
  ).map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
  const response = UrlFetchApp.fetch(c.API_URL, {
    method:'post', contentType:'application/json; charset=utf-8', payload:raw,
    headers:{'X-MBI-Timestamp':timestamp,'X-MBI-Signature':signature},
    muteHttpExceptions:true
  });
  if(response.getResponseCode()<200||response.getResponseCode()>=300)reportIngestionError_(id,response);
  const result=JSON.parse(response.getContentText());
  const watch='advisory:'+payload.threadId;
  if(result.watchAdvisory===true)p.setProperty(watch,String(Date.now()));
  if(result.watchAdvisory===false)p.deleteProperty(watch);
  p.setProperty(key,'1');
}

// Revisit a bounded, rotating batch because Gmail can retain the processed label on replies.
function checkAdvisoryReplies_(c){
  const props=PropertiesService.getScriptProperties();
  const keys=props.getKeys().filter(k=>k.indexOf('advisory:')===0).sort();
  if(!keys.length)return;
  const cursor=Number(props.getProperty('advisoryCursor')||0)%keys.length;
  const count=Math.min(c.BATCH_SIZE,keys.length);
  props.setProperty('advisoryCursor',String((cursor+count)%keys.length));
  for(let i=0;i<count;i++){
    const key=keys[(cursor+i)%keys.length];
    const thread=GmailApp.getThreadById(key.slice('advisory:'.length));
    if(!thread||!thread.getLabels().some(label=>label.getName()===c.SUBMISSION_LABEL)){
      props.deleteProperty(key);
      continue;
    }
    for(const message of thread.getMessages()){
      if(!props.getProperty(key))break;
      processMessage_(message,c);
    }
  }
}
function parseSender_(raw){const m=raw.match(/^(.*)<([^>]+)>$/);return {name:(m?m[1]:raw).trim().replace(/^"|"$/g,''),email:(m?m[2]:raw).trim().toLowerCase()}}
function submissionFolderName_(sender,date,messageId){const stamp=Utilities.formatDate(date,Session.getScriptTimeZone(),'yyyy-MM-dd HH.mm.ss');const person=(sender.name||sender.email.split('@')[0]).replace(/[\\/:*?"<>|]/g,'').replace(/\s+/g,' ').trim().slice(0,80)||'Unknown sender';return stamp+' — '+person+' — MBI-'+messageId.slice(-6)}
function getOrCreate_(parent,name){const found=parent.getFoldersByName(name);return found.hasNext()?found.next():parent.createFolder(name)}
function getOrCreateFile_(parent,name,attachment){const found=parent.getFilesByName(name);return found.hasNext()?found.next():parent.createFile(attachment.copyBlob()).setName(name)}
function driveLinkAttachments_(body,messageId){const ids=extractDriveIds_(body);return ids.map((driveId,index)=>{try{const file=DriveApp.getFileById(driveId);return {sourceAttachmentId:messageId+':drive:'+driveId,name:file.getName(),mimeType:file.getMimeType()||'application/octet-stream',bytes:file.getSize()||0,kind:kind_(file.getMimeType()||'',file.getName()),driveId:driveId,accessStatus:'approved'}}catch(_e){return {sourceAttachmentId:messageId+':drive:'+driveId,name:'Inaccessible Google Drive link ('+driveId.slice(-8)+')',mimeType:'application/octet-stream',bytes:0,kind:'link',accessStatus:'missing'}}})}
function extractDriveIds_(body){const found={},patterns=[/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)/g,/drive\.google\.com\/drive\/folders\/([A-Za-z0-9_-]+)/g,/drive\.google\.com\/(?:open|uc)\?[^\s#]*?id=([A-Za-z0-9_-]+)/g,/docs\.google\.com\/(?:document|spreadsheets|presentation)\/d\/([A-Za-z0-9_-]+)/g];patterns.forEach(re=>{let match;while((match=re.exec(body))!==null)found[match[1]]=true});return Object.keys(found)}
function isAllowed_(a){const n=a.getName().toLowerCase();return a.getBytes().length<=52428800&&(/^(image\/|video\/|audio\/|application\/pdf|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document|application\/zip)/.test(a.getContentType())||/\.(pdf|docx|zip)$/i.test(n))}
function kind_(type,name){if(type.indexOf('image/')===0)return'image';if(type.indexOf('video/')===0)return'video';if(type.indexOf('audio/')===0)return'audio';if(/zip/i.test(type+name))return'archive';return'document'}
function doPost(e){try{const data=JSON.parse(e&&e.postData&&e.postData.contents||'{}'),p=PropertiesService.getScriptProperties(),secret=p.getProperty('LAYOUT_UPLOAD_SHARED_SECRET');if(!secret||data.secret!==secret)throw new Error('Unauthorized layout upload.');if(!data.storyId||!data.name||!data.mimeType||!data.base64)throw new Error('Incomplete layout upload.');const bytes=Utilities.base64Decode(data.base64);if(bytes.length>8388608)throw new Error('Layout files must be 8 MB or smaller.');const root=DriveApp.getFolderById(p.getProperty('DRIVE_FOLDER_ID')),layouts=getOrCreate_(root,'Layout outputs'),storyFolder=getOrCreate_(layouts,String(data.storyId).replace(/[^A-Za-z0-9_-]/g,'_'));const safeName=String(data.name).replace(/[\\/:*?"<>|]/g,'_').slice(0,180),file=storyFolder.createFile(Utilities.newBlob(bytes,data.mimeType,safeName));return json_({ok:true,driveId:file.getId(),name:file.getName(),mimeType:file.getMimeType(),bytes:file.getSize()})}catch(error){return json_({ok:false,error:String(error&&error.message||error)})}}
function json_(value){return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON)}


function reportIngestionError_(id, response) {
  const status = response.getResponseCode();
  let reason = '';
  if (status === 401) {
    let message;
    try { message = JSON.parse(response.getContentText()).error; } catch (_) {}
    reason = message === 'Invalid ingestion signature.'
      ? 'CMS signature check failed. Compare INGESTION_SHARED_SECRET in Apps Script and the deployed API. Check timestamp and request encoding.'
      : 'Unexpected authentication response. Check API_URL and the deployment access settings.';
  }
  throw new Error('API rejected '+id+': '+status+' '+reason);
}

// Local checks only. No message access, network requests, or secret values in logs.
function checkIngestionSettings() {
  const p = PropertiesService.getScriptProperties();
  const url = p.getProperty('API_URL') || '';
  const secret = p.getProperty('INGESTION_SHARED_SECRET') || '';
  console.log('Standard Render endpoint: '+(url === 'https://project2-cms.onrender.com/api/ingestion/gmail'));
  console.log('Ingestion secret present: '+Boolean(secret.trim()));
  console.log('Extra whitespace around secret: '+(secret !== secret.trim()));
  console.log('Same as layout secret: '+Boolean(secret && secret === p.getProperty('LAYOUT_UPLOAD_SHARED_SECRET')));
}
