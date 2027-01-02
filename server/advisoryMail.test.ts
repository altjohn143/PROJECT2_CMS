import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import {createHmac} from "node:crypto";
import {validSignature} from "./ingestion.js";
import { expect, it, vi, afterEach } from "vitest";

afterEach(()=>{vi.unstubAllEnvs()});

it("rechecks a processed advisory thread and stops after conversion", () => {
  vi.stubEnv("INGESTION_SHARED_SECRET","fixture-only");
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
    Utilities:{formatDate:()=>"",Charset:{UTF_8:"utf8"},
      computeHmacSha256Signature:(value:string,key:string,charset:"utf8")=>
        [...new Int8Array(createHmac("sha256",key).update(value,charset).digest())]},
    Session:{getScriptTimeZone:()=>"UTC"},
    UrlFetchApp:{fetch:(_:unknown,opts:{payload:string;headers:Record<string,string>})=>{
      expect([...opts.payload].every(c=>c.charCodeAt(0)<128)).toBe(true);
      expect(validSignature(opts.payload,opts.headers["X-MBI-Timestamp"],opts.headers["X-MBI-Signature"])).toBe(true);
      const body=JSON.parse(opts.payload).body;
      sent.push(body);
      return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({watchAdvisory:body!=="full"})};
    }},
  };
  runInNewContext(readFileSync("apps-script/Code.gs","utf8"),env);
  const config={INGESTION_SHARED_SECRET:"fixture-only",ALLOWED:["staff@example.test"],SUBMISSION_LABEL:"submissions",BATCH_SIZE:3};
  messages.push(message("Advisory — Niño’s ₱500–700 🚢"));
  env.processMessage_(messages[0],config);
  expect(values.has("advisory:original")).toBe(true);
  messages.push(message("full"));
  env.checkAdvisoryReplies_(config);
  env.checkAdvisoryReplies_(config);
  expect(sent).toEqual(["Advisory — Niño’s ₱500–700 🚢","full"]);
  expect(values.has("advisory:original")).toBe(false);
});
