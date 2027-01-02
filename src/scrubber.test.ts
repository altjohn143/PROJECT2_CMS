import { describe, expect, it } from "vitest";
import { Schema } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import { scanner, defaults, parseRules } from "./scrubber";
import { correctedTransaction, findMatches } from "./scrubberDocument";

describe("Editorial Scrubber", () => {
  const scan = scanner(parseRules(defaults));
  it("respects whole words and capitalization", () => {
    expect(scan("Colour colour COLOUR discolour colour_1 écolour").map(h=>h.to))
      .toEqual(["Color","color","COLOR"]);
  });
  it("leaves addresses alone", () => {
    expect(scan("https://site.test/colour www.centre.com labour@example.org")).toEqual([]);
  });
  it("uses the longest literal phrase without cascading replacements", () => {
    const run = scanner(parseRules("trade = commerce\r\ntrade union = labor union\nlabor = work\na.b = term"));
    expect(run("trade union a.b axb").map(h=>h.to)).toEqual(["labor union","term"]);
  });
  it("supports house capitalization", () => {
    expect(scanner(parseRules("mbi = MBI"))("mbi MBI")).toEqual([{from:"mbi",to:"MBI",start:0}]);
  });
  it.each(["a=b=c","=x","x=","x=x","a=b\nA=c","x=<script>"])("rejects malformed input %s", value=>{
    expect(()=>parseRules(value)).toThrow();
  });
  it("preserves the source, marks, links and page markers during bulk review", () => {
    const schema = new Schema({nodes:{doc:{content:"block+"}, paragraph:{content:"text*",group:"block"},
      newspaperPage:{group:"block"},text:{}}, marks:{bold:{},link:{},code:{code:true}}});
    const doc = schema.node("doc",null,[
      schema.node("paragraph",null,[schema.text("Colour and centre",[schema.mark("bold")]),
        schema.text(" labour",[schema.mark("link")]), schema.text(" cheque",[schema.mark("code")])]),
      schema.node("newspaperPage"),
      schema.node("paragraph",null,[schema.text("dis"),schema.text("colour",[schema.mark("bold")])]),
    ]);
    const hits = findMatches(doc,scan);
    expect(hits.map(h=>h.from)).toEqual(["Colour","centre"]);
    const state = EditorState.create({schema,doc});
    const changed = correctedTransaction(state,hits).doc;
    expect(changed.child(0).textContent).toBe("Color and center labour cheque");
    expect(changed.child(0).child(0).marks[0].type.name).toBe("bold");
    expect(changed.child(1).type.name).toBe("newspaperPage");
    expect(state.doc.child(0).textContent).toBe("Colour and centre labour cheque");
  });
});
