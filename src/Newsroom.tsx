import {useState,useEffect} from "react";
import "./newsroom.css";
type Api=<T>(p:string,i?:RequestInit)=>Promise<T>;
type Desk={_id:string;name:string;slug:string};
const blank={name:"",slug:"",parent:"",description:"",desks:[] as string[],archived:false,count:0};
type Category=typeof blank;
export function useCatalog(api:Api){
 const [categories,set]=useState<Category[]>([]);
 const [desks,setDesks]=useState<Desk[]>([]);
 const [error,fail]=useState("");
 function load(){Promise.all([api<Category[]>("/categories"),api<Desk[]>("/desks")]).then(([c,d])=>{set(c);setDesks(d);fail("")}).catch(e=>fail(e.message))}
 useEffect(load,[]);
 return {categories,desks,error,fail,load};
}
export function Catalog({api,manage}:{api:Api;manage:boolean}){
 const {categories,desks,error,fail,load}=useCatalog(api);
 const [query,search]=useState("");
 const [item,edit]=useState<Category>();
 const [create,start]=useState(false);
 const [busy,setBusy]=useState(false);
 const [desk,filter]=useState("");
 const matches=categories.filter(c=>(!desk||c.desks.includes(desk))&&(c.name+" "+c.slug).toLowerCase().includes(query.toLowerCase()));
 return <section className="newsroom"><h1>Story categories</h1>
 <div className="nr-tools"><input type="search" placeholder="Search categories" aria-label="Search categories" value={query} onChange={e=>search(e.target.value)}/>
 <select aria-label="Filter by desk" value={desk} onChange={e=>filter(e.target.value)}><option value="">All desks</option>{desks.map(d=><option key={d.slug} value={d.slug}>{d.name}</option>)}</select>
 {manage&&<button onClick={()=>{start(true);edit(blank);fail("")}}>Add category</button>}</div>
 {item&&<form className="nr-card" onSubmit={async e=>{
 e.preventDefault();setBusy(true);
 try{await api("/categories",{method:"PUT",body:JSON.stringify({...item,create})});edit(undefined);load()}
 catch(e){fail((e as Error).message)}finally{setBusy(false)}
 }}>
 <h2>{create?"New category":item.name}</h2>
 <label>Name<input required maxLength={80} value={item.name} onChange={e=>edit({...item,name:e.target.value,slug:create?e.target.value.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,""):item.slug})}/></label>
 <label>Slug<input required disabled={!create} value={item.slug} onChange={e=>edit({...item,slug:e.target.value})}/></label>
 <label>Parent<select value={item.parent||""} onChange={e=>edit({...item,parent:e.target.value})}><option value="">None</option>{categories.filter(c=>!c.archived&&c.slug!==item.slug).map(c=><option value={c.slug} key={c.slug}>{c.name}</option>)}</select></label>
 <label>Description<textarea maxLength={500} value={item.description||""} onChange={e=>edit({...item,description:e.target.value})}/></label>
 <fieldset><legend>Available on</legend>{desks.map(d=><label key={d.slug}><input type="checkbox" checked={item.desks.includes(d.slug)} onChange={e=>edit({...item,desks:e.target.checked?[...item.desks,d.slug]:item.desks.filter(k=>k!==d.slug)})}/>{d.name}</label>)}</fieldset>
 {!create&&<label><input type="checkbox" checked={item.archived} onChange={e=>edit({...item,archived:e.target.checked})}/>Archive and keep existing stories</label>}
 <div><button disabled={busy}>Save category</button> <button type="button" onClick={()=>{edit(undefined);fail("")}}>Cancel</button></div></form>}
 {error&&<p role="alert">{error}</p>}
 <p>{matches.length} categories</p>
 {matches.map(c=><article className="nr-row" key={c.slug}><div><strong>{categories.find(t=>t.slug===c.parent)?.name} {c.parent&&" / "}{c.name}{c.archived&&" (archived)"}</strong>
 <small>{c.slug} · {desks.filter(d=>c.desks.includes(d.slug)).map(d=>d.name).join(", ")}</small>{c.description}</div>
 <span>{c.count} stories</span>{manage&&<button onClick={()=>{edit(c);start(false);fail("");window.scrollTo(0,0);document.querySelector(".workspace-main")?.scrollTo(0,0)}}>Edit</button>}</article>)}</section>
}
type Event={id:string;actor:string;reason:string;to:string;at:string};
export function History({api,id,version}:{api:Api;id:string;version:number}){
 const [events,set]=useState<Event[]>([]);
 const [error,fail]=useState("");
 useEffect(()=>{api<Event[]>("/stories/"+id+"/timeline").then(set).catch(e=>fail(e.message))},[id,version]);
 return <details className="meta-panel"><summary>Story activity ({events.length})</summary>{error}{events.map(e=><p key={e.id} className="sideitem">{e.reason||e.to}<small>{e.actor} · {new Date(e.at).toLocaleString()}</small></p>)}</details>
}
