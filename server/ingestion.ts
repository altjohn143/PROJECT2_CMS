import {Category,notifyDesk,record} from './newsroom.js'
import { dictionary } from './dictionary.js'
import { scanner } from '../src/scrubber.js'
import crypto from 'node:crypto'
import { Attachment, EditorialDesk, IngestionJob, ReporterProfile, Story, Submission } from './models.js'

export type IngestionPayload={messageId:string;threadId:string;sender:{name:string;email:string};subject:string;body:string;receivedAt:string;attachments:{sourceAttachmentId:string;name:string;mimeType:string;bytes:number;kind:'image'|'document'|'audio'|'video'|'archive'|'link'|'other';driveId?:string;checksum?:string;accessStatus?:'pending'|'approved'|'missing'|'blocked'}[]}
const slug=(v:string)=>v.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,90)
export function extractSuggestedTags(body:string){
 const match=body.match(/^\s*Suggested tags:[ \t]*([^\r\n]*)(?:\r?\n|$)/i)
 if(!match)return {body,labels:[] as string[]}
 const parts=match[1].split(',').map(tag=>tag.trim()).filter(Boolean)
 // Preserve the entire line if any tag cannot fit the CMS limits.
 if(!parts.length||parts.length>12||parts.some(tag=>tag.length>40))return {body,labels:[] as string[]}
 const seen=new Set<string>();const labels=parts.filter(tag=>{const key=tag.toLowerCase();if(seen.has(key))return false;seen.add(key);return true})
 return {body:body.slice(match[0].length).replace(/^(?:[ \t]*\r?\n)+/,''),labels}
}
export function validSignature(raw:string,timestamp:string,signature:string){const secret=process.env.INGESTION_SHARED_SECRET||'';if(!secret||!timestamp||Math.abs(Date.now()-Number(timestamp))>300000)return false;const expected=crypto.createHmac('sha256',secret).update(`${timestamp}.${raw}`).digest('hex');return signature.length===expected.length&&crypto.timingSafeEqual(Buffer.from(signature),Buffer.from(expected))}
export async function ingest(payload:IngestionPayload){const key=`gmail:${payload.messageId}`;const previous=await Submission.findOne({sourceMessageId:payload.messageId});if(previous){await IngestionJob.findOneAndUpdate({key},{$inc:{attempts:1},$set:{status:'success',lastAttemptAt:new Date(),lastSuccessAt:new Date()}},{upsert:true});// A lost API response must not prevent Gmail from watching a pending advisory.
 const linked=previous.story?await Story.findById(previous.story).select("storyType advisoryState"):null;
 return {duplicate:true,submissionId:String(previous._id),storyId:previous.story?String(previous.story):undefined,
   watchAdvisory:linked?linked.storyType==="Advisory"&&linked.advisoryState!=="Cancelled":undefined}}
 const reporter=await ReporterProfile.findOne({email:payload.sender.email.toLowerCase(),active:true});if(!reporter){await IngestionJob.findOneAndUpdate({key},{$set:{status:'triage',lastAttemptAt:new Date(),safeError:'Sender is not on the approved reporter allowlist'},$inc:{attempts:1}},{upsert:true});return {triage:true}}
 const meta=readHeaders(payload.body,"");
 const topic=meta.category?await Category.findOne({slug:slug(meta.category),archived:false})||await Category.findOne({name:meta.category,archived:false}):null;
 const suggested=meta.desk?slug(meta.desk):topic?.desks.length===1?topic.desks[0]:null;
 const desk=await EditorialDesk.findById(reporter.desk||null)|| (suggested&&await EditorialDesk.findOne({$or:[{slug:suggested},{name:meta.desk}]})) ||await EditorialDesk.findOne({slug:'business'});
 if(!desk)throw new Error('No routing desk is configured.');const existing=payload.threadId?await Submission.findOne({threadId:payload.threadId}).populate('story'):null;const extracted=extractSuggestedTags(meta.body);let story=existing?.story||await Story.create({publicId:`IN-${Date.now().toString().slice(-7)}`,headline:payload.subject.slice(0,180),byline:payload.sender.name,slug:slug(`${payload.messageId}-${payload.subject}`),body:extracted.body,labels:extracted.labels,storyType:meta.type||"Full Story",advisoryState:meta.type==="Advisory"?"Received":undefined,category:topic?.desks.includes(desk.slug)?topic.name:"General",desk,reporter:{name:payload.sender.name,email:payload.sender.email},stage:existing?'Resubmitted / Under Review':'Received',priority:'Normal'});
 let converted=false;
 if(existing?.story && story.storyType==="Advisory" && meta.type==="Full Story" &&
    story.reporter?.email?.toLowerCase()===payload.sender.email.toLowerCase()){
   const body=extracted.body.split(/(?:^|\r?\n)On [^\n]+wrote:\s*\r?\n/i)[0].trim();
   if(body && !body.startsWith(">")){
     const updated=await Story.findOneAndUpdate({_id:story._id,storyType:"Advisory",
       advisoryState:{$ne:"Cancelled"},stage:{$nin:["Withdrawn","Rejected","Published / Archived"]},currentVersion:story.currentVersion},
       {$set:{storyType:"Full Story",advisoryState:"Converted",fullReceivedAt:new Date(payload.receivedAt),
         originalAdvisory:story.body,body,stage:"Received",
         labels:[...new Map([...story.labels,...extracted.labels].map(tag=>[tag.toLowerCase(),tag])).values()].slice(0,12)},
         $inc:{currentVersion:1}},{returnDocument:"after"});
     if(updated){story=updated;converted=true}
     else if(await Story.exists({_id:story._id,storyType:"Advisory",advisoryState:{$ne:"Cancelled"},currentVersion:{$ne:story.currentVersion}})){
       throw Error("Advisory changed during conversion. Retry the email.");
     }
   }
 }
 const scrubberMatches=scanner((await dictionary()).rules)(extracted.body).length;const submission=await Submission.create({scrubberMatches,sourceMessageId:payload.messageId,threadId:payload.threadId,sender:payload.sender,subject:payload.subject,body:payload.body,receivedAt:new Date(payload.receivedAt),sourceType:'gmail',processingStatus:existing?'linked':'received',story:story._id});await record(story,converted?"Advisory converted to full story":existing?"Reporter follow-up received":"Email routed to "+desk.name);await notifyDesk(story,converted?"Full story received":existing?"Reporter follow-up received":"Received in "+desk.name);for(const file of payload.attachments)await Attachment.updateOne({submission:submission._id,sourceAttachmentId:file.sourceAttachmentId},{$setOnInsert:{story:story._id,...file,originalName:file.name}},{upsert:true});await IngestionJob.findOneAndUpdate({key},{$set:{status:'success',lastAttemptAt:new Date(),lastSuccessAt:new Date(),submission:submission._id},$inc:{attempts:1}},{upsert:true});return {duplicate:false,submissionId:String(submission._id),storyId:String(story._id),revised:Boolean(existing),watchAdvisory:story.storyType==="Advisory" && story.advisoryState!=="Cancelled"}}

export function readHeaders(raw:string,defaultType="Full Story"){
 let body=raw,category="",desk="",type=defaultType,tags="";
 while(true){
   const match=body.match(/^(Suggested category|Routing desk|Story type|Suggested tags):[ \t]*([^\r\n]+)(?:\r?\n|$)/i);
   if(!match)break;
   const key=match[1].toLowerCase(), value=match[2].trim();
   if(key==="story type" && /^(advisory|full story)$/i.test(value))type=value.toLowerCase()==="advisory"?"Advisory":"Full Story";
   else if(key==="routing desk")desk=value;
   else if(key==="suggested category")category=value;
   else if(key==="suggested tags"&&!tags)tags=match[0];
   else break;
   body=body.slice(match[0].length);
 }
 return {category,desk,type,body:tags+body};
}
