import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";

it("rechecks a processed advisory thread and stops after conversion", () => {
  const values=new Map<string,string>();
  const props={
    getKeys:()=>[...values.keys()],
    getProperty:(key:string)=>values.get(key),
    setProperty:(key:string,value:string)=>values.set(key,value),
    deleteProperty:(key:string)=>values.delete(key),
  };
  const messages:any[]=[];
  const thread={getId:()=>"original",getMessages:()=>messages,getLabels:()=>[{getName:()=>"submissions"}]};
  const message=(id:string)=>({
    getId:()=>id,getThread:()=>thread,getDate:()=>new Date(),
    getFrom:()=>"Reporter <staff@example.test>",getSubject:()=>"News",
    getPlainBody:()=>id,getAttachments:()=>[]
  });
  const sent:string[]=[];
  const env:any={
    PropertiesService:{getScriptProperties:()=>props},
    GmailApp:{getThreadById:()=>thread},
    DriveApp:{getFolderById:()=>({getFoldersByName:()=>({hasNext:()=>false}),createFolder:()=>({})})},
    Utilities:{formatDate:()=>"",computeHmacSha256Signature:()=>[]},
    Session:{getScriptTimeZone:()=>"UTC"},
    UrlFetchApp:{fetch:(_:unknown,opts:{payload:string})=>{
      const body=JSON.parse(opts.payload).body;
      sent.push(body);
      return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({watchAdvisory:body!=="full"})};
    }},
  };
  runInNewContext(readFileSync("apps-script/Code.gs","utf8"),env);
  const config={ALLOWED:["staff@example.test"],SUBMISSION_LABEL:"submissions",BATCH_SIZE:3};
  messages.push(message("advisory"));
  env.processMessage_(messages[0],config);
  expect(values.has("advisory:original")).toBe(true);
  messages.push(message("full"));
  env.checkAdvisoryReplies_(config);
  env.checkAdvisoryReplies_(config);
  expect(sent).toEqual(["advisory","full"]);
  expect(values.has("advisory:original")).toBe(false);
});
