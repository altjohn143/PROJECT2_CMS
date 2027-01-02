import {describe,it,expect} from "vitest";
import {desks,categories} from "./legacy.js";
import {readHeaders,extractSuggestedTags} from "./ingestion.js";

describe("FluentPress migration",()=>{
 it("keeps shared categories once with all desk links",()=>{
   expect(Object.keys(desks)).toHaveLength(8);
   expect(new Set(categories.map(c=>c.slug)).size).toBe(64);
   expect(new Set(categories.map(c=>c.name)).size).toBe(64);
   const links=categories.flatMap(c=>c.desks);
   expect(links).toHaveLength(82);
   expect(links.every(k=>Object.hasOwn(desks,k))).toBe(true);
   expect(categories.find(c=>c.slug==="basketball")?.desks).toEqual(["sports-team"]);
 });
 it("routes an advisory without changing the text or losing tags",()=>{
   const result=readHeaders("Suggested tags: Urgent\r\nRouting desk: sports-team\r\nStory type: Advisory\r\nSuggested category: Basketball\r\nGame tomorrow");
   expect(result).toMatchObject({desk:"sports-team",type:"Advisory",category:"Basketball"});
   expect(extractSuggestedTags(result.body)).toEqual({body:"Game tomorrow",labels:["Urgent"]});
 });
 it("preserves instructions appearing in article text",()=>{
   const body="A report\nRouting desk: news-team";
   expect(readHeaders(body)).toEqual({body,type:"Full Story",desk:"",category:""});
 });
});
