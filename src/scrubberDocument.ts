import type { Node } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";
import type { Rule, scanner } from "./scrubber";

export type Hit = Rule & {pos: number; context: string; after: string};
export function findMatches(doc: Node, scan: ReturnType<typeof scanner>) {
    const result: Hit[] = [];
    doc.descendants((node, pos, parent, index)=>{
      if (node.type.spec.code) return false;
      if (!node.text || node.marks.some(m=>m.type.name==="link" || m.type.spec.code)) return;
      const text = node.text;
      for (const h of scan(text)) {
        const end = h.start+h.from.length;
        // Never replace a partial word at the edge of a formatting mark.
        if ((!h.start && index && /[\p{L}\p{N}_]$/u.test(parent?.child(index-1).text || "")) ||
            (end===text.length && /^[\p{L}\p{N}_]/u.test(parent?.maybeChild(index+1)?.text || ""))) continue;
        result.push({...h,pos:pos+h.start,context:text.slice(Math.max(0,h.start-44),h.start),after:text.slice(end,end+44)});
      }
    });
    return result;
}

export function correctedTransaction(state: EditorState, items: Hit[]) {
    const doc = state.doc;
    const tr = state.tr;
    for (const h of [...items].reverse()) {
      tr.replaceWith(h.pos,h.pos+h.from.length,state.schema.text(h.to,doc.nodeAt(h.pos)?.marks));
    }
    return tr;
}
