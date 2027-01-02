import { useEffect, useMemo, useState } from "react";
import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { DOMSerializer } from "@tiptap/pm/model";
import { parseRules, scanner, type Rule, type Dictionary } from "./scrubber";
import "./scrubber.css";

type Api = <T>(path: string, init?: RequestInit) => Promise<T>;
function useDictionary(api: Api) {
  const [book, setBook] = useState<Dictionary>();
  const [error, setError] = useState("");
  useEffect(() => {
    api<Dictionary>("/scrubber").then(setBook).catch(e => setError(e.message));
  }, [api]);
  return {book, setBook, error, setError};
}
const serialize = (rules: Rule[]) => rules.map(r => r.from + " = " + r.to).join("\n");

export function DictionaryPage({api, admin}: {api: Api; admin: boolean}) {
  const {book, setBook, error, setError} = useDictionary(api);
  const [query, search] = useState("");
  const [edit, setEdit] = useState(-1);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [bulk, setBulk] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [limit, setLimit] = useState(50);
  if (!book) return <p>{error || "Loading dictionary…"}</p>;
  const {rules, version} = book;
  const filtered = rules.map((r,i) => ({...r,i})).filter(r =>
    (r.from+" "+r.to).toLowerCase().includes(query.trim().toLowerCase()));
  function reset() { setEdit(-1); setFrom(""); setTo(""); }
  async function save(next: Rule[]) {
    setBusy(true); setError(""); setNotice("");
    try {
      const entries = serialize(next);
      parseRules(entries);
      setBook(await api<Dictionary>("/scrubber", {method:"PUT", body:JSON.stringify({entries,version})}));
      reset(); setNotice("Dictionary saved."); return true;
    } catch (e) { setError((e as Error).message); return false; }
    finally { setBusy(false); }
  }
  async function merge() {
    try {
      const incoming = parseRules(bulk);
      const existing = new Map(rules.map(r => [r.from.toLowerCase(), r.to]));
      const added = incoming.filter(r => existing.get(r.from.toLowerCase()) !== r.to);
      const conflict = added.find(r => existing.has(r.from.toLowerCase()));
      if (conflict) throw Error("Conflicting rule for “"+conflict.from+"”. Edit the existing entry or remove this line.");
      if (!added.length) throw Error("No new rules to import.");
      if (confirm(`Add ${added.length} rules? ${incoming.length-added.length} unchanged rules will be skipped.`) &&
          await save([...rules,...added])) setBulk("");
    } catch (e) { setError((e as Error).message); }
  }
  return <section className="dictionary">
    <h1>Editorial Scrubber</h1>
    <p>These rules suggest changes to story text. Editors decide which changes to save.</p>
    {admin && <fieldset disabled={busy}>
      <form onSubmit={e => {
        e.preventDefault();
        const next = rules.slice();
        next[edit < 0 ? next.length : edit] = {from:from.trim(),to:to.trim()};
        save(next);
      }}>
        <label>Find<input required pattern="[^=]+" maxLength={100} placeholder="colour" value={from} onChange={e=>setFrom(e.target.value)}/></label>
        <label>Suggest<input required pattern="[^=]+" maxLength={100} placeholder="color" value={to} onChange={e=>setTo(e.target.value)}/></label>
        <button>{edit < 0 ? "Add rule" : "Save rule"}</button>
        {edit >= 0 && <button type="button" onClick={reset}>Cancel</button>}
      </form>
      <details><summary>Import WordPress rules</summary>
        <p>Paste one pair per line or choose a plain text file. Existing rules are kept.</p>
        <input aria-label="Dictionary file" type="file" accept=".txt,text/plain" onChange={async e=>{
          const file=e.target.files?.[0];
          if (!file) return;
          if (file.size > 4000000) return setError("Choose a file under 4 MB.");
          try { setBulk(await file.text()); } catch { setError("Unable to read file."); }
        }}/>
        <textarea aria-label="Import rules" rows={7} placeholder="cheque = check" value={bulk} onChange={e=>setBulk(e.target.value)}/>
        <button disabled={!bulk.trim()} onClick={merge}>Review import</button>
      </details>
    </fieldset>}
    <div role="status">{error || notice}</div>
    <div className="rule-list">
      <label>Search {rules.length} rules<input type="search" value={query} onChange={e=>{search(e.target.value); setLimit(50);}}/></label>
      {filtered.slice(0,limit).map(r=><div className="rule-row" key={r.i}>
        <span>{r.from}</span> → <b>{r.to}</b>
        {admin && <div><button disabled={busy} onClick={()=>{setEdit(r.i);setFrom(r.from);setTo(r.to);document.querySelector<HTMLInputElement>(".dictionary form input")?.focus();}}>Edit</button>
        <button disabled={busy} onClick={()=>{if(confirm("Delete the rule for “"+r.from+"”?")) save(rules.filter((_,i)=>i!==r.i));}}>Delete</button></div>}
      </div>)}
      {!filtered.length && <p>No matching rules.</p>}
      {filtered.length>limit && <button onClick={()=>setLimit(limit+50)}>Show more</button>}
    </div>
  </section>;
}

const key = new PluginKey<DecorationSet>("scrubber");
export const Highlights = Extension.create({
  name: "scrubber",
  addProseMirrorPlugins() {
    return [new Plugin({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, old) => tr.getMeta(key) ?? (tr.docChanged ? DecorationSet.empty : old),
      },
      props: {decorations: state => key.getState(state)},
    })];
  },
});
import { correctedTransaction, findMatches, type Hit } from "./scrubberDocument";
export function Review({api, editor, commit}: {
  api: Api; editor: Editor;
  commit: (html:string, corrections:Rule[], version:number) => Promise<boolean>;
}) {
  const {book, error} = useDictionary(api);
  const [doc, setDoc] = useState(editor.state.doc);
  const [ignored, ignore] = useState<number[]>([]);
  const [selected, select] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const scan = useMemo(()=>scanner(book?.rules || []), [book]);
  useEffect(()=>{
    const refresh = () => {setDoc(editor.state.doc); ignore([]); select([]);};
    editor.on("update", refresh);
    refresh();
    return () => {editor.off("update", refresh);};
  },[editor]);
  const hits = useMemo(()=>{
    return findMatches(doc,scan);  },[doc,scan]);
  const visible = useMemo(()=>hits.filter(h=>!ignored.includes(h.pos)),[hits,ignored]);
  useEffect(()=>{
    if (editor.isDestroyed || editor.state.doc !== doc) return;
    const marks = visible.map(h=>Decoration.inline(h.pos,h.pos+h.from.length,{class:"scrub-match"}));
    editor.view.dispatch(editor.state.tr.setMeta(key,DecorationSet.create(doc,marks)));
  },[visible,editor,doc]);
  async function apply(items: Hit[]) {
    if (!book || busy || !items.length || editor.state.doc !== doc) return;
    const tr = correctedTransaction(editor.state, items);
    const div = document.createElement("div");
    div.append(DOMSerializer.fromSchema(editor.schema).serializeFragment(tr.doc.content));
    setBusy(true);
    editor.setEditable(false,false);
    try {
      const saved = await commit(div.innerHTML,items.map(({from,to})=>({from,to})),book.version);
      if (saved && !editor.isDestroyed && editor.state.doc === doc) {
        const skipped = ignored.map(p=>tr.mapping.map(p));
        editor.view.dispatch(tr);
        ignore(skipped);
      }
    } finally {
      if (!editor.isDestroyed) editor.setEditable(true,false);
      setBusy(false);
    }
  }
  return <details className="scrub-review">
    <summary>Editorial Scrubber · {error || (!book ? "Scanning…" : visible.length+" suggestions")}</summary>
    <p>Check names, quotes and meaning before accepting. Each acceptance saves a story version. Ignored matches return on manual edits or reload.</p>
    <fieldset disabled={busy}>
      {visible.slice(0,50).map(h=><div className="suggestion" key={h.pos}>
        <label><input type="checkbox" checked={selected.includes(h.pos)} onChange={e=>select(e.target.checked?[...selected,h.pos]:selected.filter(p=>p!==h.pos))}/>
          {h.context}<mark>{h.from}</mark>{h.after} <b>→ {h.to}</b></label>
        <button onClick={()=>apply([h])}>Accept</button>
        <button onClick={()=>{ignore([...ignored,h.pos]);select(selected.filter(p=>p!==h.pos));}}>Ignore</button>
      </div>)}
      {visible.length>50 && <p>Showing the first 50 matches. Review these to see more.</p>}
      <button disabled={!selected.length} onClick={()=>apply(visible.filter(h=>selected.includes(h.pos)))}>Accept all reviewed ({selected.length})</button>
      {!!ignored.length && <button onClick={()=>ignore([])}>Show ignored ({ignored.length})</button>}
    </fieldset>
  </details>;
}
