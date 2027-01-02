import {displayStage, production, exceptions, type WorkflowLabel} from "./workflow";
import {Catalog,History,useCatalog} from "./Newsroom";
import { hasFullAccess } from "./access";
import { validateStaff, type StaffErrors } from "./staffValidation";
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useNavigate,
  useParams,
} from "react-router-dom";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Node as TiptapNode, mergeAttributes } from "@tiptap/core";
import { Document as WordDocument, Packer, Paragraph, TextRun, HeadingLevel, PageBreak } from "docx";
import "./styles.css";
import "./mailroom-fix.css";
import "./login.css";
import { DictionaryPage, Highlights, Review } from "./ScrubberPanel";
import type { Rule } from "./scrubber";
const useEffect = (
  effect: () => void | Promise<void> | (() => void),
  deps?: React.DependencyList,
) =>
  React.useEffect(() => {
    const result = effect();
    return typeof result === "function" ? result : undefined;
  }, deps);
type Role = "editor" | "layout" | "executive" | "admin";
type Stage =
  | "Received"
  | "Pending Desk Assignment"
  | "Desk Review"
  | "Under Editing"
  | "Revision Requested"
  | "Resubmitted / Under Review"
  | "Editorially Approved"
  | "Assigned to Layout"
  | "Layout In Progress"
  | "Layout Submitted"
  | "Final Review"
  | "Ready for Publication"
  | "Published / Archived"
  | "Rejected"
  | "Withdrawn";
type Person = {
  username?: string;
  id: string;
  name: string;
  email?: string;
  role: Role;
  initials: string;
  desks?: string[];
};
type Story = {
  storyType:string;
  advisoryState?:"Received"|"Awaiting"|"Converted"|"Cancelled";
  reservedPage?:string;
  expectedAt?:string;
  fullReceivedAt?:string;
  originalAdvisory?:string;
  id: string;
  dbId: string;
  kicker: string;
  headline: string;
  deck: string;
  byline: string;
  desk: string;
  deskId: string;
  reporter: string;
  stage: Stage;
  priority: "High" | "Normal" | "Low";
  labels: string[];
  category: string;
  dueDate?: string;
  body: string;
  editorId: string;
  layoutArtistId: string;
  assignee?: string;
  attachments: number;
  versions: number;
  summary: string;
  comments?: { author: string; text: string; time: string }[];
  revisions?: {
    corrections?: Rule[];
    version: number;
    editor: string;
    createdAt: string;
    changeNote?: string;
  }[];
  attachmentFiles?: {
    _id: string;
    originalName: string;
    bytes: number;
    mimeType?: string;
    kind?: string;
  }[];
  sourceSubmission?: {
    scrubberMatches?: number;
    sender?: { name?: string; email?: string };
    subject: string;
    body: string;
    receivedAt: string;
  };
};
type Staff = { _id: string; name: string; role: Role; active: boolean };
type Desk = { _id: string; name: string; slug: string };
type Output = {
  _id: string;
  version: number;
  name: string;
  kind: string;
  driveId: string;
  status: string;
  note?: string;
};
type CmsNotification = {
  _id: string;
  type: string;
  message: string;
  readAt?: string;
  createdAt: string;
  story?: { publicId: string; headline: string; storyType?: string; stage?: Stage; fullReceivedAt?: string };
};
type AttachmentPreview = {
  name: string;
  mimeType: string;
  kind: string;
  previewUrl: string;
  openUrl: string;
};
const roleName: Record<Role, string> = {
  editor: "Editor",
  layout: "Layout artist",
  executive: "Executive",
  admin: "MIS administrator",
};
// Keep the session cookie first-party through the Vercel rewrite.
const apiBase = window.location.hostname.endsWith(".vercel.app")
  ? "/api"
  : (import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "");
const api = async <T,>(p: string, i?: RequestInit, endSessionOn401 = true): Promise<T> => {
  const r = await fetch(apiBase + p, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    ...i,
  });
  if (!r.ok) {
    const e = await r.json().catch(() => ({ error: "Request failed." }));
    if (r.status === 401 && endSessionOn401) window.dispatchEvent(new Event("mbi:session-ended"));
    throw new Error(e.error);
  }
  if (i?.method && !["GET", "HEAD"].includes(i.method.toUpperCase()) && !p.startsWith("/notifications")) window.dispatchEvent(new Event("mbi:notifications-refresh"));
  return r.status === 204 ? (undefined as T) : r.json();
};
const initials = (n: string) =>
  n
    .split(" ")
    .map((x) => x[0])
    .join("")
    .slice(0, 2);
const date = (v?: string) =>
  v ? new Date(v).toLocaleDateString() : "No deadline";
const text = (h: string) => {
  const d = document.createElement("div");
  d.innerHTML = h;
  return d.textContent || "";
};
function Login({
  done,
  sessionNotice,
}: {
  done: (p: Person) => void;
  sessionNotice?: string;
}) {
  const id = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  const [err, setErr] = useState("");
  const [automatic, setAutomatic] = useState(() => {
    try { return localStorage.getItem("mbi.googleOnDemand") !== "yes"; }
    catch { return false; }
  });
  const [loadGoogle, setLoadGoogle] = useState(automatic);
  const [settings, setSettings] = useState(false);
  const [choice, setChoice] = useState(automatic);
  const [feedback, setFeedback] = useState("");
  const dialog = React.useRef<HTMLDialogElement>(null);
  function openNotice(cookies: boolean) {
    setSettings(cookies);
    setChoice(automatic);
    setFeedback("");
    dialog.current?.showModal();
  }
  function saveChoice() {
    try {
      if (choice) localStorage.removeItem("mbi.googleOnDemand");
      else localStorage.setItem("mbi.googleOnDemand", "yes");
      setFeedback("Cookie settings saved for this browser.");
    } catch {
      setFeedback("Browser storage is blocked. Your choice applies to this visit only.");
    }
    setAutomatic(choice);
    setLoadGoogle(choice);
    dialog.current?.close();
  }
  useEffect(() => {
    if (!id || !loadGoogle) return;
    const appWindow = window as any;
    const signIn = async (credential: string) => {
      setErr("");
      try {
        const r = await api<{
          user: { id: string; name: string; role: Role };
        }>("/auth/google", {
          method: "POST",
          body: JSON.stringify({ idToken: credential }),
        }, false);
        const session = await api<{ user: Omit<Person, "initials"> }>("/auth/me", undefined, false).catch(() => {
          throw new Error("Google sign-in succeeded, but the CMS could not verify your session. Please retry or contact MIS.");
        });
        if (session.user.id !== r.user.id) {
          throw new Error("Your session changed. Please sign in again.");
        }
        done({ ...session.user, initials: initials(session.user.name) });
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Sign-in failed");
      }
    };
    appWindow.mbiGoogleSignIn = signIn;
    const renderGoogleButton = () => {
      if (!appWindow.mbiGoogleInitialized) {
        window.google?.accounts.id.initialize({
          client_id: id,
          callback: ({ credential }) => appWindow.mbiGoogleSignIn?.(credential),
        });
        appWindow.mbiGoogleInitialized = true;
      }
      const el = document.getElementById("google-login");
      if (el) {
        el.replaceChildren();
        window.google?.accounts.id.renderButton(el, {
          theme: "outline",
          size: "large",
          text: "signin_with",
          width: 280,
        });
      }
    };
    if (window.google?.accounts?.id) {
      renderGoogleButton();
      return () => undefined;
    }
    let script = document.getElementById("mbi-google-identity") as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement("script");
      script.id = "mbi-google-identity";
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      document.head.append(script);
    }
    script.addEventListener("load", renderGoogleButton, { once: true });
    return () => script?.removeEventListener("load", renderGoogleButton);
  }, [id, loadGoogle]);
  return (
    <main className="login">
      <section className="login-intro" aria-label="Malaya Business Insights">
        <Link className="login-brand" to="/" aria-label="MBI Newsroom home">
          <img src="/malaya-m-logo.jpg" alt="" />
          <span>
            <strong>MBI</strong>
            <small>Malaya Business Insights</small>
          </span>
        </Link>
        <p className="login-eyebrow">Editorial operations workspace</p>
        <h1>The story moves forward, together.</h1>
        <p className="login-lede">
          One calm newsroom for the people who shape every lead, edit every
          line, and prepare every page for publication.
        </p>
        <div className="workflow-preview" aria-label="Editorial workflow">
          <span>Submitted</span>
          <i aria-hidden="true" />
          <span>Edited</span>
          <i aria-hidden="true" />
          <span>Laid out</span>
          <i aria-hidden="true" />
          <span>Ready</span>
        </div>
        <p className="login-footnote">
          Secure staff access for the Malaya Business Insights newsroom.
        </p>
      </section>
      <section className="login-card" aria-labelledby="sign-in-heading">
        <p className="card-eyebrow">Staff access</p>
        <h2 id="sign-in-heading">Welcome back.</h2>
        <p>
          Sign in with the Google account your MIS administrator has approved.
        </p>
        {loadGoogle ? <div id="google-login" /> :
          <button type="button" onClick={() => setLoadGoogle(true)}>Load Google sign-in</button>}
        {sessionNotice && <p className="notice">{sessionNotice}</p>}
        {err && <p className="notice">{err}</p>}
        <p className="login-help">
          Need access? Ask an MIS administrator to add your account and role.
        </p>
        <div className="login-links">
          <button onClick={() => openNotice(false)}>Privacy Policy</button>
          <button onClick={() => openNotice(true)}>Cookie Settings</button>
        </div>
        <small role="status">{feedback}</small>
      </section>
      <dialog ref={dialog} className="login-dialog" aria-labelledby="privacy-heading">
        <h2 id="privacy-heading">{settings ? "Cookie Settings" : "Privacy Policy"}</h2>
        {settings ? <>
          <h3>Newsroom session · Required</h3>
          <p>The CMS uses the <code>mbi_session</code> cookie to keep you signed in for up to eight hours. Signing out clears it. Blocking it prevents workspace access.</p>
          <label><input type="checkbox" checked={choice} onChange={e => setChoice(e.target.checked)} />
            Load Google sign-in automatically</label>
          <p>Google may use its own cookies when the sign-in button loads. Turn this off to load Google only when you choose “Load Google sign-in” on future visits.</p>
          <p>This browser stores your preference locally. Changing it does not clear Google cookies or undo requests already made.</p>
        </> : <>
          <p>Malaya Business Insights uses this workspace to manage staff access and produce newsroom stories.</p>
          <h3>Account and activity information</h3>
          <p>We use your Google account identifier, verified email, name, username, role and desk assignments to identify you and control access. We record sign-ins, session activity and editorial actions for security and accountability.</p>
          <h3>Newsroom records</h3>
          <p>Authorized staff can access submissions, revisions, comments, attachments and approvals according to their permissions. Executive and MIS Admin users can review staff accounts and audit records. Signing out does not erase these records.</p>
          <h3>Google services and cookies</h3>
          <p>We use Google for sign-in, Gmail for submissions and Drive for files. See <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">Google’s privacy policy</a>. Cookie Settings explains the session cookie and lets you control when Google sign-in loads.</p>
          <p>Contact your MIS administrator to ask about retention, request a correction or raise a privacy concern.</p>
        </>}
        <div className="privacy-actions">
          <button onClick={() => dialog.current?.close()}>{settings ? "Cancel" : "Close"}</button>
          <button onClick={settings ? saveChoice : () => { setSettings(true); dialog.current?.scrollTo(0,0); }}>{settings ? "Save settings" : "Cookie Settings"}</button>
        </div>
      </dialog>
    </main>
  );
}
function Status({ stage }: { stage: Stage }) {
  return (
    <span
      title={stage}
      className={"status " + stage.toLowerCase().replaceAll(/[^a-z]+/g, "-")}
    >
      {displayStage[stage] ?? stage}
    </span>
  );
}
function NewsroomSkeleton({ kind = "page" }: { kind?: "page" | "board" | "login" }) {
  if (kind === "login") return <main className="skeleton-login" aria-label="Loading MBI Newsroom"><div className="skeleton s-logo" /><div className="skeleton s-kicker" /><div className="skeleton s-title" /><div className="skeleton s-title short" /><div className="skeleton s-copy" /><div className="skeleton s-copy short" /><p>Opening your secure newsroom workspace…</p></main>;
  if (kind === "board") return <div className="skeleton-page skeleton-board" aria-label="Loading workflow board"><div className="skeleton s-kicker" /><div className="skeleton s-heading" /><div className="skeleton-lanes">{Array.from({ length: 4 }).map((_, lane) => <section key={lane}><div className="skeleton s-line" /><div className="skeleton s-card" /><div className="skeleton s-card short-card" /></section>)}</div></div>;
  return <div className="skeleton-page" aria-label="Loading newsroom content"><div className="skeleton s-kicker" /><div className="skeleton s-heading" /><div className="skeleton-metrics">{Array.from({ length: 5 }).map((_, i) => <div className="skeleton s-metric" key={i} />)}</div><div className="skeleton s-wide" /><div className="skeleton s-wide short" /><div className="skeleton s-wide" /></div>;
}
function notificationPath(item:CmsNotification,role:Role) {
  if (item.story?.stage==="Published / Archived") return "/published";
  if (role==="layout") return "/layout";
  if (item.story?.storyType==="Advisory") return "/advisories";
  if (item.type==="story.routed") return item.story?.fullReceivedAt ? "/advisories" : "/submissions";
  if (item.type.startsWith("layout.") && item.type!=="layout.submitted" && hasFullAccess(role)) return "/layout";
  if (item.type.startsWith("workflow.") || item.type.startsWith("layout.")) return "/board";
  if (item.type.startsWith("comment.")) return "/submissions";
  return "/";
}
function Notifications({items,setItems}:{items:CmsNotification[];setItems:React.Dispatch<React.SetStateAction<CmsNotification[]>>}) {
  const [open, setOpen] = useState(false);
  const sequence=React.useRef(0);
  const load = async () => {
    const request=++sequence.current;
    const data=await api<CmsNotification[]>("/notifications?includeUnread=true").catch(()=>null);
    if(data && request===sequence.current)setItems(data);
  };
  useEffect(() => {
    load();
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    const timer = window.setInterval(refresh, 5_000);
    window.addEventListener("mbi:notifications-refresh", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { sequence.current++; window.clearInterval(timer); window.removeEventListener("mbi:notifications-refresh", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, []);
  const unread = items.filter((item) => !item.readAt);
  const markRead = async (id: string) => {
    await api(`/notifications/${id}/read`, { method: "PATCH" });
    sequence.current++;
    setItems((current) => current.map((item) => item._id === id ? { ...item, readAt: new Date().toISOString() } : item));
  };
  const markAllRead = async () => {
    await api("/notifications/read-all", { method: "PATCH" });
    sequence.current++;
    setItems((current) => current.map((item) => ({ ...item, readAt: item.readAt || new Date().toISOString() })));
  };
  return <div className="notification-menu">
    <button className="notification-trigger" type="button" onClick={() => { if (!open) void load(); setOpen((value) => !value); }} aria-expanded={open} aria-label={`Notifications${unread.length ? `, ${unread.length} unread` : ""}`}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg>
      {unread.length > 0 && <b>{unread.length > 9 ? "9+" : unread.length}</b>}
    </button>
    {open && <section className="notification-panel" aria-label="Notifications">
      <header><div><p>Inbox</p><h2>Notifications</h2></div>{unread.length > 0 && <button className="quiet" type="button" onClick={markAllRead}>Mark all read</button>}</header>
      <div className="notification-list">
        {!items.length && <p className="notification-empty">You are all caught up.</p>}
        {items.map((item) => {
          const content = <><strong>{item.message}</strong><small>{new Date(item.createdAt).toLocaleString()}</small></>;
          return item.story ? <Link key={item._id} className={`notification-item${item.readAt ? "" : " unread"}`} to={`/stories/${item.story.publicId}`} onClick={() => { if (!item.readAt) void markRead(item._id); setOpen(false); }}>{content}</Link> : <button key={item._id} className={`notification-item${item.readAt ? "" : " unread"}`} type="button" onClick={() => void markRead(item._id)}>{content}</button>;
        })}
      </div>
    </section>}
  </div>;
}
function ChooseUsername({user, done, logout}: {user:Person; done:(u:Person)=>void; logout:()=>void}) {
  const [error,setError]=useState("");
  const [valid,setValid]=useState(false);
  const [busy,setBusy]=useState(false);
  return <div className="admin-modal-backdrop">
    <form className="admin-modal staff-panel username-setup" role="dialog" aria-modal="true" aria-labelledby="choose-title"
      style={{maxWidth:440,padding:28}} onSubmit={async e=>{
        e.preventDefault();
        const username=new FormData(e.currentTarget).get("username");
        setBusy(true);
        try {
          const saved=await api<{username:string}>("/auth/username",{method:"POST",body:JSON.stringify({username})});
          done({...user,username:saved.username});
        } catch(e){setError((e as Error).message);}
        finally {setBusy(false);}
      }}>
      <h2 id="choose-title">Choose your username</h2>
      <p>Signed in as {user.email}. You’ll keep using Google to sign in.</p>
      <label>Username<input autoFocus required name="username" autoComplete="username"
        disabled={busy} onChange={e=>{setValid(e.currentTarget.validity.valid);setError("")}}
        pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,29}" maxLength={30} aria-describedby="username-help"/></label>
      <p id="username-help">Use 3–30 letters, numbers, dots, underscores or hyphens. Start with a letter or number. Your username is saved in lowercase.</p>
      {error && <p role="alert">{error}</p>}
      <div><button className="save-username" type="submit" disabled={busy || !valid}>{busy ? "Saving…" : "Save username"}</button> <button type="button" disabled={busy} onClick={logout}>Sign out</button></div>
    </form>
  </div>;
}

function Shell() {
  const [u, setU] = useState<Person>();
  const [notifications,setNotifications]=useState<CmsNotification[]>([]);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [sessionNotice, setSessionNotice] = useState("");
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const navigate = useNavigate();
  const clearWorkspace = () => {
    setConfirmSignOut(false);
    setU(undefined);
    setNotifications([]);
    // A replacement navigation unmounts the previous user's route and prevents
    // their deep-linked workspace page being handed to the next sign-in.
    navigate("/", { replace: true });
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    api<{
      user: {
        id: string;
        name: string;
        role: Role;
        desks: string[];
        email: string;
      };
    }>("/auth/me")
      .then((r) => setU({ ...r.user, initials: initials(r.user.name) }))
      .catch(() => undefined)
      .finally(() => setSessionChecked(true));
    const signedOut = () => clearWorkspace();
    window.addEventListener("mbi:session-ended", signedOut);
    const refresh = window.setInterval(() => {
      api<{ user: { id: string; name: string; role: Role; desks: string[]; email: string } }>("/auth/me")
        .then((r) => setU({ ...r.user, initials: initials(r.user.name) }))
        .catch(() => undefined);
    }, 60000);
    return () => {
      window.removeEventListener("mbi:session-ended", signedOut);
      window.clearInterval(refresh);
    };
  }, [navigate]);
  useEffect(() => {
    if (!u) return;
    const configured = Number(import.meta.env.VITE_IDLE_TIMEOUT_MINUTES || 30);
    const timeoutMs = Math.max(1, Number.isFinite(configured) ? configured : 30) * 60_000;
    let timeout: number;
    const signOutForInactivity = async () => {
      try {
        await api("/auth/logout", { method: "POST" });
      } finally {
        setSessionNotice(`You were signed out after ${Math.round(timeoutMs / 60_000)} minutes of inactivity.`);
        clearWorkspace();
      }
    };
    const resetTimer = () => {
      window.clearTimeout(timeout);
      timeout = window.setTimeout(signOutForInactivity, timeoutMs);
    };
    const activityEvents = ["pointerdown", "pointermove", "keydown", "scroll", "touchstart"];
    activityEvents.forEach((event) => window.addEventListener(event, resetTimer, { passive: true }));
    resetTimer();
    return () => {
      window.clearTimeout(timeout);
      activityEvents.forEach((event) => window.removeEventListener(event, resetTimer));
    };
  }, [u?.id, navigate]);
  if (!sessionChecked) return <NewsroomSkeleton kind="login" />;
  if (!u) return <Login done={(person) => { setSessionNotice(""); setU(person); navigate("/", { replace: true }); }} sessionNotice={sessionNotice} />;
  const out = async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } finally {
      clearWorkspace();
    }
  };
  if (!u.username) return <ChooseUsername user={u} done={setU} logout={out}/>;
  const counts:Record<string,number>={};
  for(const item of notifications) {
    if(item.readAt)continue;
    const path=notificationPath(item,u.role);
    counts[path]=(counts[path]||0)+1;
  }
  const links =
    u.role === "editor"
      ? [
          ["Submissions", "/submissions"],
          ["Workflow", "/board"],
        ]
      : u.role === "layout"
        ? [["Layout workspace", "/layout"]]
        : [
              ["Submissions", "/submissions"],
              ["Workflow", "/board"],
              ["Layout workspace", "/layout"],
              ["Reports", "/reports"],
              ["MIS admin", "/admin"],
            ];
  const workspaceLinks = [["Overview", "/"], ...links, ...(u.role==="layout"?[]:[["Advisory Desk","/advisories"]]), ["Story categories","/categories"], ["Published / Archived", "/published"],
    ...(u.role === "layout" ? [] : [["Editorial Scrubber", "/scrubber"]]), ["Settings", "/settings"]];
  return (
    <div className={`role-shell role-${u.role}`}>
      <header className="mail-topbar">
        <Link to="/" className="brand">
          <span>MBI</span> Newsroom
        </Link>
        <div className="mail-topbar-title">Malaya Business Insights</div>
        <Notifications key={u.id} items={notifications} setItems={setNotifications}/>
        <button className="signout" onClick={() => setConfirmSignOut(true)}>
          Sign out
        </button>
        <span className="role-indicator">{roleName[u.role]}</span>
        <div className="avatar" title={"@"+u.username}>{u.initials}</div>
      </header>
      <div className="mail-app">
        <aside className="mail-sidebar" aria-label="Newsroom navigation">
          <p className="mail-sidebar-label">Workspace</p>
          <nav>
            {workspaceLinks.map(([label, path]) => (
              <Link key={path} to={path} aria-label={counts[path] ? `${label}, ${counts[path]} unread` : label}>
                <span className="workspace-icon" aria-hidden="true">
                  {label === "Overview" ? "▦" : label === "Settings" ? "⚙" : "▤"}
                  {!!counts[path] && <b className="workspace-count">{counts[path]>9?"9+":counts[path]}</b>}
                </span>
                {label}
              </Link>
            ))}
          </nav>
          {hasFullAccess(u.role) ? <p className="mail-sidebar-note">Full access across all desks.</p> : u.desks?.length ? <p className="mail-sidebar-note">Access is limited to your assigned editorial desks.</p> : null}
        </aside>
        <main className="workspace-main">
          <Routes key={u.id}>
          {u.role!=="layout"&&<Route path="/advisories" element={<AdvisoryDesk/>}/>}
          <Route path="/categories" element={<Catalog api={api} manage={hasFullAccess(u.role)}/>}/>
          <Route path="/" element={<Dashboard u={u} />} />
          <Route
            path="/submissions"
            element={
              u.role === "layout" ? <Navigate to="/layout" /> : <Submissions />
            }
          />
          <Route path="/stories/:id" element={<StoryPage u={u} />} />
          <Route path="/published" element={<Submissions key="published" archived />} />
          <Route
            path="/board"
            element={
              u.role === "layout" ? <Navigate to="/layout" /> : <Board u={u} />
            }
          />
          <Route path="/layout" element={<Layout u={u} />} />
          <Route
            path="/reports"
            element={
              hasFullAccess(u.role) ? (
                <Reports />
              ) : (
                <Navigate to="/" />
              )
            }
          />
          <Route
            path="/admin"
            element={hasFullAccess(u.role) ? <Admin /> : <Navigate to="/" />}
          />
          {u.role !== "layout" && <Route path="/scrubber" element={<DictionaryPage api={api} admin={hasFullAccess(u.role)} />} />}
          <Route path="/settings" element={<Settings u={u} />} />
          <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </main>
      </div>
      {confirmSignOut && <ConfirmDialog title="Sign out of MBI Newsroom?" detail="You will need to sign in again to continue your newsroom work." confirmLabel="Sign out" onCancel={() => setConfirmSignOut(false)} onConfirm={out} />}
    </div>
  );
}
function Pagination({ page, pages, total, onPageChange }: { page: number; pages: number; total: number; onPageChange: (page: number) => void }) {
  if (!total) return null;
  return <nav className="pagination" aria-label="Results pages"><span>{total} item{total === 1 ? "" : "s"} · Page {page} of {Math.max(pages, 1)}</span><div><button disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Previous</button><button disabled={page >= pages} onClick={() => onPageChange(page + 1)}>Next</button></div></nav>;
}
function AdminModal({ title, onClose, children }: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return createPortal(
    <div className="admin-modal-backdrop role-shell role-admin" onMouseDown={onClose}>
      <div className="admin-modal" role="dialog" aria-modal="true" aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}>
        <button type="button" className="admin-modal-close" aria-label="Close" onClick={onClose}>×</button>
        {children}
      </div>
    </div>,
    document.body,
  );
}

function ConfirmDialog({ title, detail, confirmLabel, danger = false, onCancel, onConfirm }: { title: string; detail: string; confirmLabel: string; danger?: boolean; onCancel: () => void; onConfirm: () => void | Promise<void> }) {
  return createPortal(<div className="confirm-backdrop" role="presentation" onMouseDown={onCancel}><section className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-detail" onMouseDown={(event) => event.stopPropagation()}><p className="confirm-kicker">Please confirm</p><h2 id="confirm-title">{title}</h2><p id="confirm-detail">{detail}</p><div className="confirm-actions"><button type="button" className="confirm-cancel" onClick={onCancel}>Keep working</button><button type="button" className={danger ? "confirm-danger" : "confirm-accept"} onClick={onConfirm}>{confirmLabel}</button></div></section></div>, document.body);
}
function Dashboard({ u }: { u: Person }) {
  const [d, setD] = useState<any>();
  useEffect(() => {
    api<any>("/dashboard").then(setD);
  }, []);
  if (!d) return <NewsroomSkeleton />;
  return (
    <>
      <section className="mast">
        <p>Good morning, {u.name.split(" ")[0]}.</p>
        <h1>The desk at a glance.</h1>
        <span>Live editorial workload and deadlines</span>
      </section>
      <section className="metrics phase4-metrics">
        {[
          ["Total submissions", d.total],
          ["Pending review", d.pending],
          ["Approved", d.approved],
          ["Layouts", d.layouts],
          ["Overdue", d.overdue],
        ].map((x) => (
          <div className="metric" key={String(x[0])}>
            <b>{x[1]}</b>
            <span>{x[0]}</span>
          </div>
        ))}
      </section>
      <section className="split">
        <div>
          <div className="sectionhead">
            <h2>Desk workload</h2>
            <Link to="/submissions">Open inbox</Link>
          </div>
          {d.byDesk.map((x: any) => (
            <p className="sideitem" key={x.desk}>
              <b>{x.desk}</b>
              <small>
                {x.total} stories · {x.editing} editing
              </small>
            </p>
          ))}
        </div>
        <aside className="brief">
          <h2>Editorial handoff</h2>
          <p>
            Approved stories move to layout only through authorized workflow
            actions.
          </p>
          <Link className="button-link" to="/board">
            Open workflow board
          </Link>
        </aside>
      </section>
      <section className="latest-work">
        <div className="sectionhead">
          <h2>{u.role === "layout" ? "Latest layout work" : "Latest work"}</h2>
          <Link to={u.role === "layout" ? "/layout" : "/submissions"}>View all</Link>
        </div>
        <div className="latest-work-list">
          {(d.latestWork || []).map((story: Story) => <Link className="latest-work-row" to={`/stories/${story.id}`} key={story.id}><span className="latest-dot" aria-hidden="true" /><div><strong>{story.headline}</strong><small>{story.desk} · {story.reporter}</small></div>{story.storyType==="Advisory"?<span className="status">{advisoryLabel(story)}</span>:<Status stage={story.stage} />}<time>{date(story.dueDate)}</time></Link>)}
          {!d.latestWork?.length && <p className="empty-state">No work is assigned to your current view yet.</p>}
        </div>
      </section>
    </>
  );
}
function advisoryLabel(story:Story) {
  if(story.advisoryState==="Cancelled")return "Cancelled";
  if(story.fullReceivedAt)return "Full Story Received";
  if(story.expectedAt && Date.parse(story.expectedAt)<Date.now())return "Overdue";
  return story.advisoryState==="Awaiting"?"Awaiting Full Story":"Advisory Received";
}
function AdvisoryDesk(){
  const [rows,setRows]=useState<Story[]>();
  const [error,fail]=useState("");
  const [filter,choose]=useState("All");
  const [refresh,reload]=useState(0);
  useEffect(()=>{
    let active=true;
    async function fetchDesk(){
      const results=new Map<string,Story>();
      for(let page=1;active;page++){
        const response=await api<{items:Story[];pages:number}>("/stories?advisories=only&limit=50&page="+page);
        response.items.forEach(story=>results.set(story.id,story));
        if(page>=response.pages)break;
      }
      if(active){
        setRows([...results.values()].sort((a,b)=>(Date.parse(a.expectedAt||"")||Infinity)-(Date.parse(b.expectedAt||"")||Infinity)));
        fail("");
      }
    }
    fetchDesk().catch(e=>{if(active)fail(e.message)});
    const timer=window.setTimeout(()=>reload(n=>n+1),60000);
    return ()=>{active=false;window.clearTimeout(timer)};
  },[refresh]);
  const visible=rows?.filter(story=>filter==="All"||advisoryLabel(story)===filter);
  return <section className="newsroom">
    <h1>Advisory Desk</h1>
    <p>Review upcoming stories and track when reporters send the full copy. Times are shown in Manila time.</p>
    <div className="nr-tools">
      <select aria-label="Advisory status" value={filter} onChange={e=>choose(e.target.value)}>
        {["All","Advisory Received","Awaiting Full Story","Overdue","Full Story Received","Cancelled"].map(label=>
          <option key={label} value={label}>{label} ({rows?.filter(s=>label==="All"||advisoryLabel(s)===label).length||0})</option>)}
      </select>
      <button onClick={()=>reload(n=>n+1)}>Refresh</button>
    </div>
    {error?<p role="alert">{error}</p>:!visible?<p>Loading advisories…</p>:!visible.length?<p>No matching advisories.</p>:null}
    {visible?.map(story=><article key={story.id} className="nr-row">
      <div><Link to={"/stories/"+story.id}><strong>{story.headline}</strong></Link>
      <small>{story.id} · {story.reporter} · {story.desk} · {story.priority} priority</small>
      <small>{story.expectedAt?"Expected "+new Date(story.expectedAt).toLocaleString("en-PH",{timeZone:"Asia/Manila"}):"No expected time"}{story.reservedPage&&" · Page "+story.reservedPage}</small></div>
      <strong className="advisory-label" data-late={advisoryLabel(story)==="Overdue"}>{advisoryLabel(story)}</strong>
    </article>)}
  </section>
}
function Submissions({ archived = false }: { archived?: boolean }) {
  const [rows, setRows] = useState<Story[]>([]);
  const [draft, setDraft] = useState("");
  const [filters, setFilters] = useState({ q: "", stage: "", page: 1 });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [meta, setMeta] = useState({ total: 0, pages: 0, page: 1 });
  const { q, stage, page } = filters;
  const [category,pick]=useState("");
  const {categories}=useCatalog(api);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    const params = new URLSearchParams({ limit: "15", page: String(page) });
    if(category)params.set("category",category);
    if (q) params.set("q", q);
    if (archived) params.set("stage", "Published / Archived");
    else if (stage) params.set("workflow", stage);
    else params.set("excludePublished", "true");
    api<{ items: Story[]; total: number; page: number; pages: number }>(
      "/stories?" + params,
    ).then((result) => {
      if (!active) return;
      setRows(result.items);
      setMeta({ total: result.total, pages: result.pages, page: result.page });
    }).catch(() => {
      if (active) setFailed(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [filters, archived,category]);

  const clearFilters = () => {
    pick("");
    setDraft("");
    setFilters({ q: "", stage: "", page: 1 });
  };
  return (
    <>
      <section className="pagehead inbox-head">
        <div>
          <p>{archived ? "Completed stories" : "Submission desk"}</p>
          <h1>{archived ? "Published / Archived" : "Incoming stories"}</h1>
        </div>
        <form className="filterbar" role="search" onSubmit={(event) => {
          event.preventDefault();
          setFilters({ q: draft.trim(), stage, page: 1 });
        }}>
          <select aria-label="Filter categories" value={category} onChange={e=>{pick(e.target.value);setFilters({...filters,page:1})}}>
            <option value="">All categories</option><option>General</option>{categories.map(c=><option key={c.slug}>{c.name}</option>)}
          </select>
          <input
            type="search"
            placeholder="Story ID, headline or reporter"
            aria-label="Search by story ID, headline or reporter"
            maxLength={120}
            value={draft}
            onChange={(event) => {
              const value = event.target.value;
              setDraft(value);
              if (!value.trim() && q) setFilters({ q: "", stage, page: 1 });
            }}
          />
          {!archived && <select aria-label="Workflow stage" value={stage} onChange={(event) =>
            setFilters({ q: draft.trim(), stage: event.target.value, page: 1 })
          }>
            <option value="">All stages</option>
            <optgroup label="Production">{production.slice(0,-1).map(x=><option key={x}>{x}</option>)}</optgroup>
            <optgroup label="Exceptions">{exceptions.map(x=><option key={x}>{x}</option>)}</optgroup>
          </select>}
          <button type="submit">Search</button>
          <button type="button" disabled={!draft && !stage && !q && !category} onClick={clearFilters}>
            Clear filters
          </button>
        </form>
      </section>
      {loading ? <p className="empty-state" role="status">Loading stories…</p> :
        failed ? <p className="empty-state" role="alert">
          Couldn’t load stories. <button className="admin-table-link" onClick={() => setFilters({ ...filters })}>Try again</button>
        </p> : !rows.length ? <p className="empty-state" role="status">
          {q || stage ? "No stories match. Clear filters to see all stories in this view." : archived ? "No archived stories yet." : "No incoming stories yet."}
        </p> : <>
      <div className="table">
        <div className="thead">
          <span>Story</span>
          <span>Desk</span>
          <span>Status</span>
          <span>Due</span>
        </div>
        {rows.map((s) => (
          <Link to={"/stories/" + s.id} className="trow" key={s.id}>
            <div>
              <strong>{s.headline}</strong>
              <small>
                {s.id} · {s.reporter} · {s.category}
              </small>
            </div>
            <span>{s.desk}</span>
            {s.storyType==="Advisory"?<span className="status">{advisoryLabel(s)}</span>:<Status stage={s.stage} />}
            <span>{date(s.dueDate)}</span>
          </Link>
        ))}
      </div>
      <Pagination {...meta} onPageChange={(page) => setFilters({ ...filters, page })} />
      </>}
    </>
  );
}
const NewspaperPage = TiptapNode.create({
  name: "newspaperPage", group: "block", atom: true,
  addAttributes() { return { page: { default: "A1", parseHTML: (element) => element.getAttribute("data-page"), renderHTML: (attributes) => ({ "data-page": attributes.page }) } }; },
  parseHTML() { return [{ tag: "div[data-newspaper-page]" }]; },
  renderHTML({ HTMLAttributes }) { return ["div", mergeAttributes(HTMLAttributes, { "data-newspaper-page": "", class: "newspaper-page-marker", contenteditable: "false" }), `Newspaper page: ${HTMLAttributes["data-page"]}`]; },
});
function Tools({ e }: { e: any }) {
  if (!e) return null;
  return (
    <div className="editor-tools">
      {[
        [
          "Bold",
          () => e.chain().focus().toggleBold().run(),
          e.isActive("bold"),
        ],
        [
          "Italic",
          () => e.chain().focus().toggleItalic().run(),
          e.isActive("italic"),
        ],
        [
          "Subhead",
          () => e.chain().focus().toggleHeading({ level: 2 }).run(),
          e.isActive("heading", { level: 2 }),
        ],
        [
          "Section",
          () => e.chain().focus().toggleHeading({ level: 3 }).run(),
          e.isActive("heading", { level: 3 }),
        ],
        [
          "Bullets",
          () => e.chain().focus().toggleBulletList().run(),
          e.isActive("bulletList"),
        ],
        [
          "Numbered",
          () => e.chain().focus().toggleOrderedList().run(),
          e.isActive("orderedList"),
        ],
        [
          "Quote",
          () => e.chain().focus().toggleBlockquote().run(),
          e.isActive("blockquote"),
        ],
        ["Rule", () => e.chain().focus().setHorizontalRule().run(), false],
        ["Undo", () => e.chain().focus().undo().run(), false],
        ["Redo", () => e.chain().focus().redo().run(), false],
      ].map(([name, run, active]: any) => (
        <button className={active ? "active" : ""} onClick={run} key={name}>
          {name}
        </button>
      ))}
    </div>
  );
}
function FloatingNotice({ message, error, dismiss }: { message: string; error: boolean; dismiss: () => void }) {
  useEffect(() => { if (!message) return; const timer = window.setTimeout(dismiss, 5000); return () => window.clearTimeout(timer); }, [message, error]);
  return message ? createPortal(<div className={`story-toast ${error ? "story-toast-error" : "story-toast-success"}`} role={error ? "alert" : "status"}><span>{message}</span><button type="button" aria-label="Dismiss notification" onClick={dismiss}>×</button></div>, document.body) : null;
}
const suggestedTags = [
  "APPROVED", "Archived", "Assigned to Layout", "Awaiting Review",
  "Breaking News", "Digital Edition", "Done Layout", "For Online Posting", "For Print Only",
];

function StoryTags({ story, role, update, readOnly = false, inQueue = false }: {
  inQueue?: boolean;
  readOnly?: boolean;
  story: Story;
  role: Role;
  update: (story: Story) => void;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const tags = story.labels || [];
  const editable = !readOnly && (role === "editor" || hasFullAccess(role) || role === "layout");
  const has = (name: string) => tags.some(tag => tag.toLowerCase() === name.toLowerCase());
  const full = tags.length >= 12;

  async function change(labels: string[], clear = false) {
    setError("");
    try {
      if (inQueue || role === "layout") {
        setBusy(true);
        const saved = await api<Story>("/stories/" + story.id, {
          method: "PATCH",
          body: JSON.stringify({ labels, expectedVersion: story.versions }),
        });
        update({ ...story, labels: saved.labels, versions: saved.versions });
      } else update({ ...story, labels });
      if (clear) setDraft("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save tags.");
    } finally {
      setBusy(false);
    }
  }

  function add() {
    const name = draft.trim();
    if (!name || busy || full) return;
    if (has(name)) return setError("This tag is already on the story.");
    change([...tags, name], true);
  }

  return <div className="story-tags" aria-busy={busy}>
    <strong>Tags · {tags.length}/12</strong>
    {tags.length > 0 && <div>{tags.map(tag => <span className="status" key={tag}>
      {tag}{editable && <button type="button" disabled={busy} aria-label={`Remove ${tag}`}
        onClick={() => change(tags.filter(item => item !== tag))}>×</button>}
    </span>)}</div>}
    {editable && <>
      <div className="tag-entry">
        <input aria-label="Add a tag" placeholder="Custom tag" maxLength={40} value={draft}
          disabled={busy || full} onChange={e => { setDraft(e.target.value); setError(""); }}
          onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); add(); } }} />
        <button type="button" disabled={busy || full || !draft.trim()} onClick={add}>Add</button>
      </div>
      <strong>Suggested tags</strong>
      <div>{suggestedTags.filter(tag => !has(tag)).map(tag =>
        <button className="tag-option" type="button" key={tag} disabled={busy || full}
          onClick={() => change([...tags, tag])}>+ {tag}</button>)}</div>
      <small role="status">{full && "Remove a tag to add another. "}
        {busy ? "Saving tags…" : inQueue || role === "layout" ? "Tags save automatically." : "Select Save version to save tags."}
      </small>
      {error && <small role="alert">{error}</small>}
    </>}
  </div>;
}

function Headline({value,disabled,onChange}:{value:string;disabled:boolean;onChange:(value:string)=>void}) {
  const ref=React.useRef<HTMLTextAreaElement>(null);
  React.useLayoutEffect(()=>{
    const field=ref.current!;
    const fit=()=>{
      field.style.height="auto";
      field.style.height=field.scrollHeight+"px";
    };
    fit();
    const observer=new ResizeObserver(fit);
    observer.observe(field.parentElement!);
    document.fonts.addEventListener("loadingdone",fit);
    return ()=>{
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone",fit);
    };
  },[value]);
  return <textarea ref={ref} aria-label="Headline" className="headline-input"
    rows={1} maxLength={180} disabled={disabled} value={value}
    onKeyDown={e=>{if(e.key==="Enter"&&!e.nativeEvent.isComposing)e.preventDefault()}}
    onChange={e=>onChange(e.target.value.replace(/[\r\n]+/g," "))}/>;
}
function StoryPage({ u }: { u: Person }) {
  const catalog=useCatalog(api);
  const [categoryQuery,findCategory]=useState("");
  const savedDesk=React.useRef("");
  const canReview = u.role === "editor" || hasFullAccess(u.role);
  const { id } = useParams();
  const [s, setS] = useState<Story>(),
    [people, setP] = useState<Staff[]>([]),
    [note, setN] = useState(""),
    [comment, setC] = useState(""),
    [feedback, setF] = useState(""),
    [preview, setPreview] = useState<AttachmentPreview>();
  const [noticeError, setNoticeError] = useState(false);
  const canEdit = canReview && !!s && s.advisoryState!=="Cancelled" && !["Layout Submitted","Final Review","Ready for Publication","Published / Archived"].includes(s.stage);
  const [reviewOutputs, setReviewOutputs] = useState<Output[]>([]);
  const [reviewNote, setReviewNote] = useState("");
  const [confirmAction, setConfirmAction] = useState<"handoff" | "approve" | "revision" | "publish" | null>(null);
  const [manualSaving, setManualSaving] = useState(false);
  const savingRef = React.useRef(false);
  const showNotice = (message: string, isError = false) => { setNoticeError(isError); setN(message); };
  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => setN(""), 5000);
    return () => window.clearTimeout(timer);
  }, [note, noticeError]);
  const ed = useEditor({
    extensions: [StarterKit, NewspaperPage, Highlights],
    content: "<p></p>",
    editable: canEdit,
    editorProps: { attributes: { class: "tiptap-content" } },
  });
  const load = () => {
    api<Story>("/stories/" + id).then((x) => {
      savedDesk.current=x.deskId;
      setS(x);
      // A route change can destroy Tiptap while this request is in flight.
      if (ed && !ed.isDestroyed && !ed.isFocused) ed.commands.setContent(x.body || "<p></p>");
    });
    if (canReview && id) api<Output[]>(`/stories/${id}/layout-outputs`).then(setReviewOutputs).catch(() => setReviewOutputs([]));
  };
  useEffect(()=>{if(ed&&!ed.isDestroyed)ed.setEditable(canEdit,false)},[ed,canEdit]);
  useEffect(load, [id, ed]);
  useEffect(()=>{
    if (canEdit && s?.deskId)
      api<Staff[]>("/assignees?desk=" + encodeURIComponent(s.deskId))
        .then(setP)
        .catch(() => setP([]));
    else setP([]);
  },[s?.deskId,canEdit]);
  const save = async (auto = false, handoff = false, review?: {html:string; corrections:Rule[]; version:number}, advisoryAction?:"Awaiting"|"Cancelled") => {
    if (!s || !ed) return false;
    if(auto && s.deskId!==savedDesk.current)return false;
    if (savingRef.current) {
      if (!auto) showNotice("A save is already in progress. Please wait.");
      return false;
    }
    savingRef.current = true;
    if (!auto) { setManualSaving(true); setN(""); }
    const savedBody = review?.html ?? ed.getHTML();
    try {
      const next = await api<Story & {revision?: NonNullable<Story["revisions"]>[number]}>("/stories/" + s.id, {
        method: "PATCH",
        body: JSON.stringify({
          kicker: s.kicker,
          headline: s.headline,
          deck: s.deck,
          byline: s.byline,
          body: savedBody,
          summary: s.summary,
          category: s.category,storyType:s.storyType,
          ...(s.storyType==="Advisory"?{advisoryAction,expectedAt:s.expectedAt||null,reservedPage:s.reservedPage||""}:{}),
          priority: s.priority,
          dueDate: s.dueDate || null,
          editor: s.editorId || undefined,
          layoutArtist: !auto ? s.layoutArtistId || undefined : undefined,
          sendToLayout: handoff,
          desk: s.deskId,
          labels: s.labels || [],
          expectedVersion: s.versions,
          corrections: review?.corrections,
          dictionaryVersion: review?.version,
          changeNote: review ? "Editorial Scrubber" : auto ? "Autosaved editorial draft" : "Editorial update",
        }),
      });
      savedDesk.current=next.deskId;
      setS((current) => current?.id === s.id ? { ...current, ...next, labels: current.labels, body: savedBody,
        revisions: next.revision ? [next.revision, ...(current.revisions || [])] : current.revisions } : current);
      if (!auto) showNotice(next.stage === "Assigned to Layout" && s.stage !== "Assigned to Layout" ? "Story saved and sent to the layout artist." : "Version saved.");
      return true;
    } catch (e) {
      showNotice(e instanceof Error ? e.message : "Save failed", true);
      return false;
    } finally {
      savingRef.current = false;
      if (!auto) setManualSaving(false);
    }
  };
  const confirmWorkflow = async () => {
    const action = confirmAction;
    setConfirmAction(null);
    if (!s || !action) return;
    if (action === "handoff") { await save(false, true); return; }
    try {
      if (action === "publish") {
        const updated = await api<Story>(`/stories/${s.id}/transition`, { method: "POST", body: JSON.stringify({ stage: "Published / Archived" }) });
        setS((current) => current ? { ...current, ...updated } : current);
        showNotice("Story marked as published and archived.");
      } else {
        const output = reviewOutputs[0];
        if (!output) throw new Error("No layout file is available for review.");
        await api(`/layout-outputs/${output._id}/decision`, { method: "POST", body: JSON.stringify({ approved: action === "approve", note: reviewNote.trim() }) });
        setReviewNote("");
        showNotice(action === "revision" ? "Layout changes requested." : output.kind === "final" ? "Final layout approved for publication." : "Proof approved; the artist can upload the final file.");
        load();
      }
    } catch (error) { showNotice(error instanceof Error ? error.message : "Workflow action failed.", true); }
  };
  useEffect(() => {
    if (!ed || !s) return;
    const t = window.setTimeout(() => {
      if (ed.getHTML() !== s.body && canEdit) save(true);
    }, 1500);
    return () => clearTimeout(t);
  }, [ed?.getHTML(), s?.id, s?.body, s?.versions]);
  const post = async () => {
    if (s && comment) {
      await api("/stories/" + s.id + "/comments", {
        method: "POST",
        body: JSON.stringify({ content: comment }),
      });
      setC("");
      load();
    }
  };
  const mail = async () => {
    if (s && feedback) {
      await api("/stories/" + s.id + "/feedback", {
        method: "POST",
        body: JSON.stringify({ type: "revision_request", message: feedback }),
      });
      setF("");
      showNotice("Revision request queued for Gmail delivery.");
      load();
    }
  };
  const showPreview = async (attachment: NonNullable<Story["attachmentFiles"]>[number]) => {
    if (!s) return;
    try {
      const result = await api<AttachmentPreview>(
        `/stories/${encodeURIComponent(s.id)}/attachments/${encodeURIComponent(attachment._id)}/preview`,
      );
      setPreview(result);
    } catch (e) {
      showNotice(e instanceof Error ? e.message : "Attachment preview is unavailable.", true);
    }
  };
  if (!s) return <div className="loading">Loading story…</div>;
  return (
    <>
      <div className="crumb">
        <Link to="/submissions">Submissions</Link> / {s.id}
      </div>
      <FloatingNotice message={note} error={noticeError} dismiss={() => setN("")} />
      {manualSaving && createPortal(<div className="story-toast story-toast-pending" role="status">Saving version…</div>, document.body)}
      <section className="storytop">
        <div>
          {s.storyType==="Advisory"?<span className="status">{advisoryLabel(s)}</span>:<Status stage={s.stage} />}
          <label className="story-field-label" htmlFor="story-kicker">Kicker / section label</label>
          <input
            id="story-kicker"
            aria-label="Kicker"
            className="kicker-input"
            disabled={!canEdit}
            onChange={(e) => setS({ ...s, kicker: e.target.value })}
            placeholder="Kicker / section label"
            value={s.kicker}
          />
          <Headline disabled={!canEdit} value={s.headline} onChange={headline=>setS({...s,headline})}/>
          <label className="story-field-label" htmlFor="story-deck">Dropper / deck</label>
          <textarea
            id="story-deck"
            aria-label="Deck"
            className="deck-input"
            disabled={!canEdit}
            onChange={(e) => setS({ ...s, deck: e.target.value })}
            placeholder="Dropper / deck: a short standfirst for the story"
            value={s.deck}
          />
          <input
            aria-label="Byline"
            className="byline-input"
            disabled={!canEdit}
            onChange={(e) => setS({ ...s, byline: e.target.value })}
            placeholder="Byline"
            value={s.byline}
          />
          <p>
            {s.desk} · original submission from {s.reporter}
          </p>
        </div>
        <div className="story-actions">
          {canEdit && (
            <button disabled={manualSaving} onClick={() => save()}>{manualSaving ? "Saving…" : "Save version"}</button>
          )}
          {canEdit && s.storyType!=="Advisory" && s.layoutArtistId && ["Received", "Pending Desk Assignment", "Desk Review", "Under Editing", "Resubmitted / Under Review", "Editorially Approved"].includes(s.stage) && <button disabled={manualSaving} onClick={() => setConfirmAction("handoff")}>Save and send to layout</button>}
          {u.role !== "layout" && <Link className="workflow-link" to="/board">Open workflow board <span aria-hidden="true">→</span></Link>}
        </div>
      </section>
      {s.storyType==="Advisory"&&<section className="workflow-review">
        <h2>{advisoryLabel(s)}</h2>
        <p>The original reporter should reply in this email thread with “Story type: Full Story” on the first line, followed by the article.</p>
        {canEdit&&<>
          <label>Full story expected (Manila time)<input type="datetime-local"
            value={s.expectedAt?new Date(Date.parse(s.expectedAt)+8*3600000).toISOString().slice(0,16):""}
            onChange={e=>setS({...s,expectedAt:e.target.value?new Date(e.target.value+"+08:00").toISOString():undefined})}/></label>
          <label>Reserved page<input placeholder="e.g. A3" maxLength={30} value={s.reservedPage||""} onChange={e=>setS({...s,reservedPage:e.target.value})}/></label>
          {s.advisoryState!=="Awaiting"&&<button disabled={manualSaving} onClick={()=>save(false,false,undefined,"Awaiting")}>Review and await full story</button>}
          <button disabled={manualSaving} className="quiet" onClick={()=>{if(confirm("Cancel this advisory? Its record will remain, and replies will no longer convert it."))save(false,false,undefined,"Cancelled")}}>Cancel advisory</button>
        </>}
      </section>}
      {s.fullReceivedAt&&<details className="meta-panel"><summary>Full story received · View original advisory</summary><div>{text(s.originalAdvisory||"")}</div></details>}
      {s.storyType!=="Advisory"&&canReview && ["Layout Submitted", "Final Review", "Ready for Publication"].includes(s.stage) && <section className="workflow-review"><h2>Layout review and publication</h2>{s.stage === "Ready for Publication" ? <><p>Confirm that the story has been published before marking it as published and archived.</p><button onClick={() => setConfirmAction("publish")}>Mark as published</button></> : <>{reviewOutputs[0] ? <><p>Latest {reviewOutputs[0].kind}: <a href={`https://drive.google.com/file/d/${encodeURIComponent(reviewOutputs[0].driveId)}/view`} target="_blank" rel="noreferrer">{reviewOutputs[0].name} ↗</a></p><label htmlFor="layout-review-note">Changes needed (required when requesting changes)</label><textarea id="layout-review-note" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} placeholder="Describe what the layout artist should change" /><div><button onClick={() => setConfirmAction("approve")}>{reviewOutputs[0].kind === "final" ? "Approve for publication" : "Approve proof"}</button><button className="quiet" onClick={() => { if (!reviewNote.trim()) { showNotice("Describe the layout changes needed first.", true); return; } setConfirmAction("revision"); }}>Request layout changes</button></div></> : <p>No layout file is available for review.</p>}</>}</section>}
      {confirmAction && <ConfirmDialog title={confirmAction === "handoff" ? "Send this story to layout?" : confirmAction === "publish" ? "Mark this story as published?" : confirmAction === "revision" ? "Request layout changes?" : "Approve this layout?"} detail={confirmAction === "handoff" ? "This saves your changes, approves the story for layout, and notifies the assigned artist." : confirmAction === "publish" ? "Confirm that publication has already happened. This updates the CMS record; it does not publish to a website." : confirmAction === "revision" ? "The story will return to the layout artist with your note." : "The layout artist will be notified of the review decision."} confirmLabel={confirmAction === "handoff" ? "Send to layout" : confirmAction === "publish" ? "Mark as published" : confirmAction === "revision" ? "Request changes" : "Approve"} onCancel={() => setConfirmAction(null)} onConfirm={confirmWorkflow} />}
      <section className="story-workspace">
        <article>
          {canEdit && <><Tools e={ed} /><div className="page-marker-tools"><label htmlFor="newspaper-page">Newspaper page</label><input id="newspaper-page" placeholder="e.g. A1 or A3" maxLength={10} /><button type="button" onClick={() => { const input = document.getElementById("newspaper-page") as HTMLInputElement; const page = input.value.trim().toUpperCase(); if (!/^[A-Z]{1,3}[0-9]{1,3}$/.test(page)) { showNotice("Enter a page such as A1 or A3.", true); return; } ed?.chain().focus().insertContent({ type: "newspaperPage", attrs: { page } }).run(); input.value = ""; }}>Insert page marker</button><small>Place the cursor where this newspaper page begins, then save the story.</small></div></>}
          {canEdit && <div className="page-marker-guide"><strong>How to assign newspaper pages</strong><ol><li>Click in the story where the page begins. For the first page, click before the first paragraph.</li><li>Enter a page such as A1 above, then select <b>Insert page marker</b>.</li><li>For a continuation, click where it begins and insert another marker, such as A3.</li><li>Select <b>Save version</b>. The layout artist can then copy each marked section.</li></ol><small>These markers are instructions for the layout team; they do not automatically determine how much text fits on a newspaper page.</small></div>}
          {canEdit && ed && <Review key={s.id} api={api} editor={ed}
            commit={(html, corrections, version)=>save(false,false,{html,corrections,version})}/>}
          {canEdit&&ed&&<div className="page-marker-tools"><button type="button" onClick={()=>{
            const blocks=s.storyType==="Advisory"?["What’s happening","When and where","Contact and next steps"]:["Lead","Background","Key quote","Details and conclusion"];
            ed.chain().focus().insertContentAt(ed.state.doc.content.size,blocks.flatMap(text=>[{type:"heading",attrs:{level:3},content:[{type:"text",text}]},{type:"paragraph"}])).run();
          }}>Append {s.storyType} template</button><small>Adds editable headings below the story. Remove prompts before publication.</small></div>}
          <EditorContent editor={ed} />
          <div className="editor-foot">
            <span>
              {
                text(ed?.getHTML() || s.body)
                  .trim()
                  .split(/\s+/)
                  .filter(Boolean).length
              }{" "}
              words
            </span>
            <span>v{s.versions} · autosave 1.5 s</span>
          </div>
        </article>
        <aside>
          <section className="meta-panel">
            <h2>Editorial details</h2>
            {s.reservedPage&&<p>Reserved page · {s.reservedPage}</p>}
            <label>Story type<select disabled={!canEdit||!!s.advisoryState||!!s.layoutArtistId||!["Received","Pending Desk Assignment","Desk Review","Under Editing"].includes(s.stage)} value={s.storyType} onChange={e=>setS({...s,storyType:e.target.value})}><option>Advisory</option><option>Full Story</option></select></label>
            <label>Routing desk<select disabled={!canEdit} value={s.deskId} onChange={e=>{
              const d=catalog.desks.find(d=>d._id===e.target.value);
              findCategory("");if(d)setS({...s,deskId:d._id,desk:d.name,category:"General",editorId:"",layoutArtistId:""});
            }}>
            <option value={s.deskId}>{s.desk}</option>
            {catalog.desks.filter(d=>d._id!==s.deskId&&(hasFullAccess(u.role)||u.desks?.includes(d._id))).map(d=><option key={d.slug} value={d._id}>{d.name}</option>)}
            </select></label>
            {canEdit&&<small className="desk-help">Changing desks clears assignments and resets the category. Autosave resumes when you save.</small>}
            {canEdit&&<label className="desk-filter">Filter desk categories
              <input type="search" aria-label="Search desk categories" placeholder="Search categories" value={categoryQuery} onChange={e=>findCategory(e.target.value)}/>
            </label>}
            <label>Category<select disabled={!canEdit} value={s.category} onChange={e=>setS({...s,category:e.target.value})}>
            <option>{s.category}</option>{s.category!=="General"&&<option>General</option>}
            {catalog.categories.filter(c=>c.name.toLowerCase().includes(categoryQuery.toLowerCase())&&!c.archived&&c.name!==s.category&&c.desks.includes(catalog.desks.find(d=>d._id===s.deskId)?.slug||"")).map(c=><option key={c.slug}>{c.name}</option>)}
            </select></label>
            {catalog.error&&<small role="alert">{catalog.error}</small>}
            <label>
              Priority
              <select
                disabled={!canEdit}
                value={s.priority}
                onChange={(e) =>
                  setS({ ...s, priority: e.target.value as Story["priority"] })
                }
              >
                <option>High</option>
                <option>Normal</option>
                <option>Low</option>
              </select>
            </label>
            <label>
              Deadline
              <input
                disabled={!canEdit}
                type="date"
                value={s.dueDate?.slice(0, 10) || ""}
                onChange={(e) =>
                  setS({
                    ...s,
                    dueDate: e.target.value
                      ? new Date(e.target.value).toISOString()
                      : undefined,
                  })
                }
              />
            </label>
            <StoryTags key={s.id} story={s} role={u.role} readOnly={!canEdit && u.role!=="layout"} update={setS} />
            <label>
              Editor
              <select
                disabled={!canEdit}
                value={s.editorId}
                onChange={(e) => setS({ ...s, editorId: e.target.value })}
              >
                <option value="">Unassigned</option>
                {people
                  .filter((p) => (p.role === "editor" || hasFullAccess(p.role)) && p.active)
                  .map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </label>
            {s.storyType!=="Advisory"&&<label>
              Layout artist
              <select
                disabled={!canEdit}
                value={s.layoutArtistId}
                onChange={(e) => setS({ ...s, layoutArtistId: e.target.value })}
              >
                <option value="">Unassigned</option>
                {people
                  .filter((p) => (p.role === "layout" || hasFullAccess(p.role)) && p.active)
                  .map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.name}
                    </option>
                  ))}
              </select>
              {canEdit && <small>Choose an artist, then select Save and send to layout when the story is ready.</small>}
            </label>}
          </section>
          <section className="meta-panel">
            <h2>Source package</h2>
            <p className="sideitem">Original submission preserved</p>
            {s.attachmentFiles?.map((x) => (
              <div className="sideitem attachment-link" key={x._id}>
                <b>{x.originalName}</b>
                <small>{Math.ceil(x.bytes / 1024)} KB · {x.kind || "file"}</small>
                <span>
                  <button className="quiet" onClick={() => showPreview(x)} type="button">
                    Preview
                  </button>
                  <a
                    href={`${apiBase}/stories/${encodeURIComponent(s.id)}/attachments/${encodeURIComponent(x._id)}/open`}
                    rel="noreferrer"
                    target="_blank"
                  >
                    Open in Drive
                  </a>
                </span>
              </div>
            ))}
          </section>
          <section className="meta-panel">
            <History key={s.id+s.stage} api={api} id={s.id} version={s.versions}/>
            <h2>Revision history</h2>
            {s.revisions?.map((x) => (
              <p className="sideitem" key={x.version}>
                v{x.version} · {x.editor}
                <small>{x.changeNote}</small>
                {!!x.corrections?.length && <small>{new Date(x.createdAt).toLocaleString()} · {x.corrections.map(c=>c.from+" → "+c.to).join(", ")}</small>}
              </p>
            ))}
          </section>
          {s.sourceSubmission && (
            <details className="meta-panel source-email">
              <summary>Original reporter email</summary>
              <p>
                <b>{s.sourceSubmission.sender?.name || "Reporter"}</b>
                <small>{s.sourceSubmission.sender?.email}</small>
              </p>
              <p className="source-subject">{s.sourceSubmission.subject}</p>
              {s.sourceSubmission.scrubberMatches != null && <small>{s.sourceSubmission.scrubberMatches} dictionary matches on receipt</small>}
              <pre>{s.sourceSubmission.body}</pre>
            </details>
          )}
        </aside>
      </section>
      {preview && (
        <div className="preview-backdrop" onMouseDown={() => setPreview(undefined)} role="presentation">
          <section
            aria-label={`Preview: ${preview.name}`}
            aria-modal="true"
            className="preview-dialog"
            onMouseDown={(event) => event.stopPropagation()}
            role="dialog"
          >
            <header>
              <div>
                <p>Attachment preview</p>
                <h2>{preview.name}</h2>
              </div>
              <button aria-label="Close preview" onClick={() => setPreview(undefined)} type="button">
                ×
              </button>
            </header>
            <iframe src={preview.previewUrl} title={`Preview of ${preview.name}`} />
            <footer>
              <span>Preview is rendered securely by Google Drive.</span>
              <a href={preview.openUrl} rel="noreferrer" target="_blank">
                Open in Google Drive
              </a>
            </footer>
          </section>
        </div>
      )}
      <section className="collaboration">
        <div>
          <h2>Discussion</h2>
          {s.comments?.map((x, i) => (
            <div className="comment" key={i}>
              <b>{x.author}</b>
              <p>{x.text}</p>
            </div>
          ))}
          <textarea
            value={comment}
            onChange={(e) => setC(e.target.value)}
            placeholder="Add a note. @Full Name notifies a colleague."
          />
          <button onClick={post}>Post note</button>
        </div>
        {canEdit && (
          <div>
            <h2>Reporter communication</h2>
            <textarea
              value={feedback}
              onChange={(e) => setF(e.target.value)}
              placeholder="Revision feedback for reporter"
            />
            <button onClick={mail}>Queue revision request</button>
            <p className="hint">
              Includes {s.id}; delivery waits for the authorized Gmail
              integration.
            </p>
          </div>
        )}
      </section>
    </>
  );
}
function Card({ s }: { s: Story }) {
  return (
    <div className="card">
      {s.storyType==="Advisory"?<span className="status">{advisoryLabel(s)}</span>:<Status stage={s.stage} />}
      <Link to={"/stories/" + s.id}>
        <h3>{s.headline}</h3>
      </Link>
      <p>
        {s.desk} · {s.assignee || "Unassigned"}
      </p>
    </div>
  );
}
function Lane({ stage, rows }: { stage: WorkflowLabel; rows: Story[] }) {
  return (
    <section className="lane">
      <h2>
        {stage}
        <span>{rows.length}</span>
      </h2>
      {rows.map((s) => (
        <Card key={s.id} s={s} />
      ))}
    </section>
  );
}
function Board({ u }: { u: Person }) {
  const [rows, setRows] = useState<Story[]>([]),
    [loading, setLoading] = useState(true);
  const [failed,setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    async function loadBoard() {
      const items = new Map<string,Story>();
      for(let page=1; active; page++) {
        const result = await api<{items:Story[];pages:number}>("/stories?advisories=exclude&limit=50&page="+page);
        result.items.forEach(story=>items.set(story.id,story));
        if(page>=result.pages) break;
      }
      if(active) setRows([...items.values()]);
    }
    loadBoard().catch(()=>{if(active)setFailed(true)}).finally(()=>{if(active)setLoading(false)});
    return ()=>{active=false};
  }, []);
  const inLane = (label:WorkflowLabel) => rows.filter(story=>displayStage[story.stage]===label);
  if(failed) return <p role="alert">Could not load the board. Refresh to try again.</p>;
  if (loading) return <NewsroomSkeleton kind="board" />;
  return (
    <>
      <section className="pagehead">
        <div>
          <p>Workflow</p>
          <h1>Production board</h1>
        </div>
        <span className="rolechip">{roleName[u.role]}</span>
      </section>
      <div className="board" role="region" aria-label="Production stages" tabIndex={0}>
        {production.map(label=><Lane key={label} stage={label} rows={inLane(label)} />)}
      </div>
      <h2 className="exception-title">Exceptions</h2>
      <div className="board" role="region" aria-label="Workflow exceptions" tabIndex={0}>
        {exceptions.map(label=><Lane key={label} stage={label} rows={inLane(label)} />)}
      </div>
      <p className="hint">View story progress here. Select a story to open its details.</p>
    </>
  );
}
function Layout({ u }: { u: Person }) {
  const [confirmUpload, setConfirmUpload] = useState(false);
  const approvedUpload = React.useRef(false);
  const uploadForm = React.useRef<HTMLFormElement | null>(null);
  const [rows, setRows] = useState<Story[]>([]),
    [s, setS] = useState<Story>(),
    [out, setO] = useState<Output[]>([]),
    [note, setN] = useState(""),
    [noticeError, setNoticeError] = useState(false),
    [uploading, setUploading] = useState(false),
    [loading, setLoading] = useState(true),
    [page, setPage] = useState(1),
    [meta, setMeta] = useState({ total: 0, pages: 0 });
  const load = (nextPage = page) => {
    setLoading(true);
    return api<{ items: Story[]; total: number; page: number; pages: number }>(`/layout/queue?limit=15&page=${nextPage}`).then((result) => {
      setRows(result.items);
      setPage(result.page);
      setMeta({ total: result.total, pages: result.pages });
      setS((current) => result.items.find((item) => item.id === current?.id) || result.items[0]);
    }).finally(() => setLoading(false));
  };
  useEffect(() => { load(1); }, []);
  useEffect(() => {
    if (s)
      api<Output[]>("/stories/" + s.id + "/layout-outputs")
        .then(setO)
        .catch(() => setO([]));
  }, [s?.id]);
  const copyStory = async () => {
    if (!s) return;
    const escape = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] || char);
    const html = [s.kicker && `<p>${escape(s.kicker)}</p>`, `<h1>${escape(s.headline)}</h1>`, s.deck && `<p>${escape(s.deck)}</p>`, s.byline && `<p>${escape(s.byline)}</p>`, s.body].filter(Boolean).join("");
    const plain = [s.kicker, s.headline, s.deck, s.byline, text(s.body)].filter(Boolean).join("\n\n");
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") throw new Error("Rich-text copy is not supported in this browser.");
      await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([plain], { type: "text/plain" }) })]);
      setNoticeError(false); setN("Edited story copied with available formatting.");
    } catch (error) { setNoticeError(true); setN(error instanceof Error ? error.message : "Could not copy the story."); }
  };
  const newspaperSections = (() => {
    if (!s) return [] as { page: string; html: string }[];
    const container = document.createElement("div");
    container.innerHTML = s.body || "";
    const sections: { page: string; html: string }[] = [];
    let current = { page: "Unassigned beginning", html: "" };
    for (const node of Array.from(container.childNodes)) {
      if (node instanceof HTMLElement && node.hasAttribute("data-newspaper-page")) {
        if (current.html.trim()) sections.push(current);
        current = { page: node.getAttribute("data-page") || "Unassigned", html: "" };
      } else current.html += node instanceof Element ? node.outerHTML : node.textContent || "";
    }
    if (current.html.trim()) sections.push(current);
    return sections;
  })();
  const copySection = async (html: string) => {
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") throw new Error("Rich-text copy is not supported in this browser.");
      await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text(html)], { type: "text/plain" }) })]);
      setNoticeError(false); setN("Page section copied.");
    } catch (error) { setNoticeError(true); setN(error instanceof Error ? error.message : "Could not copy this page."); }
  };
  const downloadWord = async () => {
    if (!s) return;
    try {
      const paragraphs: Paragraph[] = [];
      const title = (value: string, heading?: typeof HeadingLevel.HEADING_1) => { if (value.trim()) paragraphs.push(new Paragraph({ text: value, ...(heading ? { heading } : {}) })); };
      title(s.kicker || ""); title(s.headline, HeadingLevel.HEADING_1); title(s.deck || ""); title(s.byline || "");
      const inline = (node: Node, bold = false, italics = false): TextRun[] => {
        if (node.nodeType === Node.TEXT_NODE) return [new TextRun({ text: node.textContent || "", bold, italics })];
        if (!(node instanceof HTMLElement)) return [];
        if (node.tagName === "BR") return [new TextRun({ break: 1 })];
        return Array.from(node.childNodes).flatMap((child) => inline(child, bold || ["STRONG", "B"].includes(node.tagName), italics || ["EM", "I"].includes(node.tagName)));
      };
      newspaperSections.forEach((section, index) => {
        if (index > 0) paragraphs.push(new Paragraph({ children: [new PageBreak()] }));
        paragraphs.push(new Paragraph({ children: [new TextRun({ text: `Newspaper page: ${section.page}`, bold: true })] }));
        const container = document.createElement("div"); container.innerHTML = section.html;
        for (const node of Array.from(container.childNodes)) {
          if (node instanceof HTMLElement && ["UL", "OL"].includes(node.tagName)) {
            Array.from(node.children).forEach((item, i) => paragraphs.push(new Paragraph({ children: [new TextRun(node.tagName === "OL" ? `${i + 1}. ` : "• "), ...inline(item)] })));
          } else if (node instanceof HTMLElement && /^H[1-3]$/.test(node.tagName)) {
            paragraphs.push(new Paragraph({ children: inline(node), heading: node.tagName === "H1" ? HeadingLevel.HEADING_1 : node.tagName === "H2" ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3 }));
          } else paragraphs.push(new Paragraph({ children: inline(node) }));
        }
      });
      const blob = await Packer.toBlob(new WordDocument({ sections: [{ children: paragraphs }] }));
      const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = `${s.id}-story.docx`; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNoticeError(false); setN("Word document downloaded.");
    } catch (error) { setNoticeError(true); setN(error instanceof Error ? error.message : "Could not create the Word document."); }
  };
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!s) return;
    // Keep a stable DOM reference; React clears currentTarget after an await.
    const form = e.currentTarget;
    const f = new FormData(form);
    const kind = String(f.get("kind") || "proof") as "proof" | "final";
    const file = f.get("file");
    if (!(file instanceof File) || !file.size) {
      setNoticeError(true); setN("Choose a proof or final file to upload.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setNoticeError(true); setN("Layout files must be 8 MB or smaller.");
      return;
    }
    if (!approvedUpload.current) { uploadForm.current = form; setConfirmUpload(true); return; }
    approvedUpload.current = false;
    try {
      setUploading(true);
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
        reader.onerror = () => reject(new Error("The selected file could not be read."));
        reader.readAsDataURL(file);
      });
      await api("/stories/" + s.id + "/layout-uploads", {
        method: "POST",
        body: JSON.stringify({
          name: file.name,
          mimeType: file.type || "application/octet-stream",
          base64,
          kind,
          note: f.get("note"),
        }),
      });
      setNoticeError(false); setN(kind === "final" ? "Final file submitted for publication review." : "Proof uploaded to the controlled Drive folder.");
      form.reset();
      load();
      api<Output[]>("/stories/" + s.id + "/layout-outputs").then(setO);
    } catch (x) {
      setNoticeError(true); setN(x instanceof Error ? x.message : "Submission failed");
    } finally {
      setUploading(false);
    }
  };
  if (loading) return <NewsroomSkeleton />;
  return (
    <>
      <section className="pagehead">
        <div>
          <p>Layout desk</p>
          <h1>Approved stories & proofs</h1>
        </div>
      </section>
      <FloatingNotice message={note} error={noticeError} dismiss={() => setN("")} />
      <section className="layout-grid">
        <aside className="layout-list">
          {rows.map((x) => (
            <button
              onClick={() => setS(x)}
              className={s?.id === x.id ? "selected" : ""}
              key={x.id}
            >
              <b>{x.headline}</b>
              <span>
                {x.desk} · {x.attachments} assets · {x.priority || "Normal"} priority
              </span>
            </button>
          ))}
        </aside>
        <article className="layout-detail">
          {s && (
            <>
              {s.storyType==="Advisory"?<span className="status">{advisoryLabel(s)}</span>:<Status stage={s.stage} />}
              <h2>{s.headline}</h2>
              <button type="button" className="button-link" onClick={copyStory}>Copy all edited story</button>
              <button type="button" className="button-link" onClick={downloadWord}>Download Word document</button>
              <p className="hint">Copies the edited story and available formatting. Original email fonts and sizes are not stored.</p>
              <p>{s.storyType} · {s.category}{s.reservedPage&&" · Reserved page "+s.reservedPage}</p><h3>Newspaper page assignments</h3>
              <p className="hint">Select <b>Copy section</b> beside a page, then paste its text into your layout. Text before the first marker appears as “Unassigned beginning.” Markers are editorial instructions; final fit depends on the newspaper layout.</p>
              {newspaperSections.map((section, index) => <div className="newspaper-section" key={`${section.page}-${index}`}><strong>{section.page}</strong><button type="button" onClick={() => copySection(section.html)}>Copy section</button></div>)}
              <StoryTags key={s.id} story={s} role={u.role} inQueue readOnly={!(u.role === "layout" || hasFullAccess(u.role))}
                update={next => {
                  setRows(items => items.map(item => item.id === next.id ? next : item));
                  setS(current => current?.id === next.id ? next : current);
                }} />
              <p>{s.summary || text(s.body).slice(0, 250)}</p>
              <Link to={"/stories/" + s.id}>Open editorial package</Link>
              <h3>Layout versions</h3>
              {out.map((o) => (
                <div className="output-row" key={o._id}>
                  <span>
                    <b>
                      v{o.version} · {o.name}
                    </b>
                    <small>
                      {o.kind} · {o.status} · Drive ID {o.driveId}
                    </small>
                    {o.note && <small>Review / production note: {o.note}</small>}
                  </span>
                </div>
              ))}
              {(u.role === "layout" || hasFullAccess(u.role)) && (
                <form className="layout-form" onSubmit={submit}>
                  <h3>Submit proof or final file</h3>
                  <input
                    required
                    className="layout-file-input"
                    name="file"
                    type="file"
                    accept=".pdf,.docx,.zip,image/*"
                  />
                  <select name="kind">
                    <option value="proof">Proof — editor approval required</option>
                    <option value="final">Final file — send to final review</option>
                  </select>
                  <textarea name="note" placeholder="Production note" />
                  <button disabled={uploading}>{uploading ? "Uploading to Drive…" : "Upload layout file"}</button>
                  <p className="hint">
                    PDF, DOCX, ZIP, or image · maximum 8 MB. The file is stored
                    in the controlled Drive folder and is not made public.
                  </p>
                </form>
              )}
            </>
          )}
        </article>
      </section>
      {!rows.length && <p className="empty-state">No approved stories are assigned to this layout queue.</p>}
      <Pagination {...meta} page={page} onPageChange={load} />
      {confirmUpload && <ConfirmDialog title="Submit this layout file?" detail="The selected proof or final file will be uploaded to Drive and sent for review." confirmLabel="Upload file" onCancel={() => setConfirmUpload(false)} onConfirm={() => { setConfirmUpload(false); approvedUpload.current = true; uploadForm.current?.requestSubmit(); }} />}
    </>
  );
}
function Reports() {
  const [rows, setRows] = useState<any[]>([]),
    [q, setQ] = useState(""),
    [loading, setLoading] = useState(true),
    [page, setPage] = useState(1),
    [meta, setMeta] = useState({ total: 0, pages: 0 });
  const load = (nextPage = page) => {
    setLoading(true);
    return api<{ items: any[]; total: number; page: number; pages: number }>(
      "/activity?limit=30&page=" + nextPage + (q ? "&q=" + encodeURIComponent(q) : ""),
    ).then((result) => { setRows(result.items); setPage(result.page); setMeta({ total: result.total, pages: result.pages }); }).finally(() => setLoading(false));
  };
  useEffect(() => { load(1); }, []);
  if (loading) return <NewsroomSkeleton />;
  return (
    <>
      <section className="pagehead">
        <div>
          <p>Executive</p>
          <h1>Activity reports</h1>
        </div>
        <div className="filterbar">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && load(1)}
            placeholder="Filter action"
          />
          <a className="export" href={apiBase + "/reports/activity.csv"}>
            Export CSV
          </a>
        </div>
      </section>
      <div className="table">
        <div className="thead">
          <span>When</span>
          <span>Actor</span>
          <span>Action</span>
          <span>Target</span>
        </div>
        {rows.map((x) => (
          <div className="trow" key={x._id}>
            <span>{date(x.createdAt)}</span>
            <span>{x.actor?.name || "System"}</span>
            <span>{x.action}</span>
            <span>{x.targetType}</span>
          </div>
        ))}
      </div>
      {!rows.length && <p className="empty-state">No activity matches this report view.</p>}
      <Pagination {...meta} page={page} onPageChange={load} />
    </>
  );
}
function AccountOverview({ users }: { users?: { active: boolean; role: Role }[] }) {
  const active = users?.filter((user) => user.active).length ?? 0;
  const cards = [
    {
      label: "Total Staff Accounts",
      count: users?.length,
      path: "M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M16 4a4 4 0 0 1 0 8m3 3a4 4 0 0 1 3 4v2",
    },
    {
      label: "Active Accounts",
      count: active,
      path: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7.5 12l3 3 6-6",
    },
    {
      label: "MIS Administrators",
      count: users?.filter((user) => user.role === "admin").length,
      path: "M12 2 4 5v6q0 7 8 11 8-4 8-11V5ZM8.5 11.5l2.5 2.5 4.5-5",
    },
    {
      label: "Inactive Accounts",
      count: users && users.length - active,
      path: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M8 12h8",
    },
  ];
  return (
    <>
      <div className="account-heading">
        <strong>MIS Administration</strong>
        <h1>Account Access</h1>
        <p>Review staff accounts and manage newsroom roles and desk assignments.</p>
      </div>
      <dl className="account-summary" aria-label="Account summary" aria-busy={!users}>
        {cards.map(({ label, count, path }) => (
          <div key={label}>
            <dt>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d={path} />
              </svg>
              {label}
            </dt>
            <dd>{users ? count : <span className="skeleton" />}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

type StaffAccount = {
  username?: string;
  lastLoginAt?: string;
  _id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
};

function StaffAccounts({ users, loading, onAdd, onManage }: {
  users: StaffAccount[];
  loading: boolean;
  onAdd: () => void;
  onManage: (id: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const query = search.trim().toLowerCase();
  const filtered = users.filter((user) =>
    (!role || user.role === role) &&
    (!status || user.active === (status === "active")) &&
    (!query || user.name.toLowerCase().includes(query) || user.email?.toLowerCase().includes(query))
  );
  const pageSize = 10;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages);
  const start = (current - 1) * pageSize;
  const visible = filtered.slice(start, start + pageSize);
  const reset = () => {
    setSearch("");
    setRole("");
    setStatus("");
    setPage(1);
  };

  return (
    <section className="admin-table-card staff-directory" aria-labelledby="staff-title">
      <div className="admin-table-heading">
        <h2 id="staff-title">Staff accounts</h2>
        <button disabled={loading} onClick={onAdd}>Add staff account</button>
      </div>
      <div className="staff-filters" onChange={() => setPage(1)}>
        <label>
          Search accounts
          <input type="search" placeholder="Name or email address" value={search}
            onChange={(event) => setSearch(event.target.value)} />
        </label>
        <label>
          Role
          <select value={role} onChange={(event) => setRole(event.target.value)}>
            <option value="">All roles</option>
            {Object.entries(roleName).map(([value, label]) =>
              <option key={value} value={value}>{label}</option>
            )}
          </select>
        </label>
        <label>
          Status
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </label>
        <button className="admin-table-link" onClick={reset} disabled={!search && !role && !status}>
          Clear filters
        </button>
      </div>
      {loading ? (
        <div className="staff-message" role="status">
          Loading staff accounts…
          {[1, 2, 3].map((row) => <div key={row} className="skeleton" />)}
        </div>
      ) : !visible.length ? (
        <div className="staff-message" role="status">
          {users.length ? "No matching accounts. Try another name or email, or clear the filters."
            : "No staff accounts yet. Select Add staff account to create the first one."}
        </div>
      ) : (
        <>
          <table aria-labelledby="staff-title" role="table">
            <thead role="rowgroup">
              <tr role="row">
                {["Staff member", "Role", "Status", "Last Login", "Action"].map((title) =>
                  <th key={title} role="columnheader" scope="col">{title}</th>
                )}
              </tr>
            </thead>
            <tbody role="rowgroup">
              {visible.map((user) => (
                <tr key={user._id} role="row">
                  <td role="cell">
                    <div className="staff-person">
                      <span aria-hidden="true">{initials(user.name).toUpperCase()}</span>
                      <div><strong>{user.name}</strong>{user.username && <small>@{user.username}</small>}<small>{user.email}</small></div>
                    </div>
                  </td>
                  <td role="cell">{roleName[user.role]}</td>
                  <td role="cell">
                    <span className="staff-badge" data-active={user.active}>
                      {user.active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td role="cell" className="last-login">{user.lastLoginAt ?
                    <time dateTime={user.lastLoginAt}>{new Date(user.lastLoginAt).toLocaleString("en-PH",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Manila"})} PHT</time> : "No login recorded"}</td>
                  <td role="cell">
                    <button aria-label={`Manage ${user.name}`} onClick={() => onManage(user._id)}>Manage</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="staff-footer">
            <span role="status">
              {start + 1}–{start + visible.length} of {filtered.length} {filtered.length === 1 ? "account" : "accounts"}
              {filtered.length !== users.length && ` (${users.length} total)`}
            </span>
            <nav aria-label="Staff account pages">
              <button disabled={current === 1} onClick={() => setPage(current - 1)}>Previous</button>
              <span>Page {current} of {pages}</span>
              <button disabled={current === pages} onClick={() => setPage(current + 1)}>Next</button>
            </nav>
          </div>
        </>
      )}
    </section>
  );
}

type StaffMember = StaffAccount & { desks?: (string | Desk)[] };
type StaffAction = "Archive" | "Delete";

function StaffDialog({ title, busy, onClose, children, confirm = false }: {
  title: string;
  busy: boolean;
  onClose: () => void;
  children: React.ReactNode;
  confirm?: boolean;
}) {
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return createPortal(
    <dialog ref={ref} className="admin-modal-backdrop staff-layer role-admin"
      aria-label={title} role={confirm ? "alertdialog" : "dialog"}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); if (!busy) onClose(); }}
      onMouseDown={event => { if (!busy && event.target === event.currentTarget) onClose(); }}>
      <div className="admin-modal staff-panel" data-confirm={confirm}>
        {children}
      </div>
    </dialog>, document.body,
  );
}

function staffValues(form: HTMLFormElement, desks: Desk[], manage: boolean) {
  const fields = new FormData(form);
  if (!manage) return validateStaff(fields, desks);

  // Editing retains the existing PATCH rules and active flag.
  const name = String(fields.get("name") || "").trim();
  const email = String(fields.get("email") || "").trim();
  const role = String(fields.get("role") || "");
  const access = fields.getAll("desks");
  const errors: StaffErrors = {};
  if (name.length < 2) errors.name = "Enter at least two characters for the full name.";
  if (!/^\S+@\S+\.\S+$/.test(email) || form.querySelector<HTMLInputElement>("[name=email]")?.validity.typeMismatch)
    errors.email = "Enter a valid Google email, such as name@example.org.";
  if (["editor", "layout"].includes(role) && !access.length)
    errors.desks = "Select at least one editorial desk for this role.";
  return { data: { name, email, role, active: fields.has("active"), desks: access }, errors };
}

function StaffEditor({ users, desks, person, onSelect, onClose, onSuccess }: {
  users: StaffMember[];
  desks: Desk[];
  person?: StaffMember;
  onSelect: (id: string) => void;
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [role, setRole] = useState<Role>(person?.role ?? "editor");
  const [errors, setErrors] = useState<StaffErrors>();
  const [failure, setFailure] = useState("");
  const [action, setAction] = useState<StaffAction>();
  const [busy, setBusy] = useState(false);
  const pending = React.useRef(false);
  const duplicateEmail = React.useRef("");
  const duplicateMessage = "A staff account already exists for this Google email.";
  const validate = (form: HTMLFormElement) => {
    const result = staffValues(form, desks, Boolean(person));
    if (duplicateEmail.current && duplicateEmail.current === result.data.email.toLowerCase())
      result.errors.email = duplicateMessage;
    else duplicateEmail.current = "";
    return result;
  };
  const title = person ? "Manage staff account" : "Add staff account";
  const required = <span className="staff-required" aria-hidden="true">*</span>;
  const needsDesk = role === "editor" || role === "layout";
  const fieldProps = (key: keyof StaffErrors) => ({
    "aria-invalid": Boolean(errors?.[key]),
    "aria-describedby": errors?.[key] ? "staff-error-" + key : undefined,
  });
  const errorFor = (key: keyof StaffErrors) => errors?.[key] && (
    <small className="staff-issue" id={"staff-error-" + key} role="alert">{errors[key]}</small>
  );

  const run = async (path: string, request: RequestInit, message: string, email?: string) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setFailure("");
    try {
      await api(path, request);
      onSuccess(message);
    } catch (error) {
      const reason = error instanceof Error && error.message ? error.message : "Couldn’t update staff accounts. Please try again.";
      if (email && reason === duplicateMessage) {
        duplicateEmail.current = email.toLowerCase();
        setErrors({ email: reason });
        requestAnimationFrame(() => document.getElementById("staff-email")?.focus());
      } else setFailure(reason);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const result = validate(form);
    setErrors(result.errors);
    setFailure("");
    const first = Object.keys(result.errors)[0];
    if (first) {
      requestAnimationFrame(() => form.querySelector<HTMLElement>(`[name="${first}"], #staff-${first}`)?.focus());
      return;
    }
    void run(person ? "/users/" + person._id : "/users",
      { method: person ? "PATCH" : "POST", body: JSON.stringify(result.data) },
      person ? "Account access saved." : "Staff account provisioned.", result.data.email);
  };

  const cancelAction = () => { setAction(undefined); setFailure(""); };
  const deleting = action === "Delete";
  return (
    <StaffDialog title={title} busy={busy} onClose={onClose}>
      <div className="staff-heading">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <circle cx="9" cy="7" r="4" /><path d="M2 21v-2a6 6 0 0 1 6-6h2a6 6 0 0 1 4 1.5" />
          <path d={person ? "M15 18l5-5 2 2-5 5-3 1z" : "M19 10v8m-4-4h8"} />
        </svg>
        <div>
          <h2>{title}</h2>
          <p>{person ? "Update profile details and newsroom access." : "Set up a staff profile and assign newsroom access."}</p>
        </div>
        <button type="button" aria-label="Close" disabled={busy} onClick={onClose}>×</button>
      </div>
      <form noValidate onSubmit={submit} aria-busy={busy}
        onChange={event => {
          setFailure("");
          if (errors) setErrors(validate(event.currentTarget).errors);
        }}>
        <fieldset className="staff-fields" disabled={busy}>
          {person && (
            <div className="staff-profile">
              <span aria-hidden="true">{initials(person.name).toUpperCase()}</span>
              <label>Staff account
                <select value={person._id} onChange={event => onSelect(event.target.value)}>
                  {users.map(user => <option key={user._id} value={user._id}>{user.name} — {user.email}</option>)}
                </select>
              </label>
              <span className="staff-badge" data-active={person.active}>{person.active ? "Active" : "Inactive"}</span>
            </div>
          )}
          <h3>Personal information</h3>
          <div className="staff-pair">
            <label>Full name {required}
              <input required name="name" defaultValue={person?.name} autoComplete="off" {...fieldProps("name")} />
              {errorFor("name")}
            </label>
            <label>Google email {required}
              <input required id="staff-email" name="email" type="email" defaultValue={person?.email} autoComplete="off" {...fieldProps("email")} />
              {errorFor("email")}
            </label>
          </div>
          <h3>Access and permissions</h3>
          <div className={person ? "staff-pair" : undefined}>
            <label>Account role {required}
              <select required name="role" value={role} onChange={event => setRole(event.target.value as Role)} {...fieldProps("role")}>
                {Object.entries(roleName).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              {errorFor("role")}
            </label>
            {person && <label className="staff-check staff-active"><input type="checkbox" name="active" defaultChecked={person.active} />Active account</label>}
          </div>
          <fieldset id="staff-desks" tabIndex={-1} {...fieldProps("desks")}>
            <legend>Editorial desks {needsDesk && required}</legend>
            <p>{hasFullAccess(role) ? "Full access to all desks and system functions." : needsDesk ? "Select at least one desk for this role." : "Optional for this role."}</p>
            <div className="staff-desks">
              {desks.map(desk => (
                <label key={desk._id} className="staff-check">
                  <input name="desks" type="checkbox" value={desk._id}
                    defaultChecked={person?.desks?.some(item => (typeof item === "string" ? item : item._id) === desk._id)} />
                  {desk.name}
                </label>
              ))}
            </div>
            {!desks.length && <p>No editorial desks are available.</p>}
            {errorFor("desks")}
          </fieldset>
          {person && (
            <div className="staff-admin-actions">
              <strong>Account actions</strong>
              {(["Archive", "Delete"] as const).map(label => (
                <button key={label} type="button" className={label === "Delete" ? "staff-delete" : "staff-archive"}
                  onClick={() => { setFailure(""); setAction(label); }}>{label}</button>
              ))}
            </div>
          )}
        </fieldset>
        {!action && failure && <div className="staff-failure" role="alert">{failure}</div>}
        <div className="staff-footer">
          <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="submit" className="staff-primary" disabled={busy}>
            {busy && !action ? (person ? "Saving…" : "Provisioning…") : (person ? "Save account access" : "Provision account")}
          </button>
        </div>
      </form>
      {person && action && (
        <StaffDialog title={action + " staff account?"} confirm busy={busy} onClose={cancelAction}>
          <h2>{action} staff account?</h2>
          <p><strong>{person.name}</strong> ({person.email})</p>
          <p>{deleting ? "Deleting this account is permanent. Archive it instead to keep its history." : "Archiving turns off newsroom access and keeps the account history."}</p>
          {failure && <div className="staff-failure" role="alert">{failure}</div>}
          <div className="staff-footer">
            <button type="button" disabled={busy} onClick={cancelAction}>Cancel</button>
            <button type="button" className={deleting ? "staff-danger" : "staff-primary"} disabled={busy}
              onClick={() => void run("/users/" + person._id + (deleting ? "" : "/archive"),
                { method: deleting ? "DELETE" : "POST" }, deleting ? "Staff account deleted." : "Staff account archived.")}>
              {busy ? (deleting ? "Deleting…" : "Archiving…") : action + " account"}
            </button>
          </div>
        </StaffDialog>
      )}
    </StaffDialog>
  );
}

function Admin() {
  const [staffDialog, setStaffDialog] = useState<"add" | "manage" | null>(null);
  const [users, setU] = useState<StaffMember[]>([]),
    [desks, setD] = useState<Desk[]>([]),
    [id, setId] = useState(""),
    [note, setN] = useState(""),
    [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const load = async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const [people, availableDesks] = await Promise.all([
        api<StaffMember[]>("/people"),
        api<Desk[]>("/desks"),
      ]);
      setU(people);
      setD(availableDesks);
      if (!id && people[0]) setId(people[0]._id);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };
  useEffect(load, []);
  const person = users.find((x) => x._id === id);
  return (
    <>
      {loadFailed ? (
        <div className="admin-table-card" role="alert">
          Couldn’t load account access. <button className="admin-table-link" onClick={load}>Try again</button>
        </div>
      ) : (
        <AccountOverview users={loading ? undefined : users} />
      )}
      <FloatingNotice message={note} error={false} dismiss={() => setN("")} />
      {!loadFailed && (
        <StaffAccounts
          users={users}
          loading={loading}
          onAdd={() => setStaffDialog("add")}
          onManage={(userId) => {
            setId(userId);
            setStaffDialog("manage");
          }}
        />
      )}
      <SecurityCenter />
      <IntegrationPanel />
      {staffDialog && (
        <StaffEditor key={staffDialog === "manage" ? id : "add"}
          users={users} desks={desks} person={staffDialog === "manage" ? person : undefined}
          onSelect={setId} onClose={() => setStaffDialog(null)}
          onSuccess={message => {
            setStaffDialog(null);
            setN(message);
            void load();
          }}
        />
      )}
    </>
  );
}
function SecurityCenter(){
  type PersonRow={_id:string;name:string;role:Role};
  type Summary={jobs:number;uncovered:string[];privileged:PersonRow[];
    sessions:{user:PersonRow|null;createdAt:string;expiresAt:string}[];
    events:{_id:string;actor?:PersonRow;action:string;createdAt:string}[]};
  const [data,set]=useState<Summary>();
  const [error,fail]=useState("");
  function refresh(){api<Summary>("/security").then(d=>{set(d);fail("")}).catch(e=>fail(e.message))}
  useEffect(refresh,[]);
  async function revoke(user:PersonRow){
    if(!confirm("Sign "+user.name+" out on all devices?"))return;
    try{await api("/security/"+user._id+"/revoke",{method:"POST"});refresh()}
    catch(e){fail((e as Error).message)}
  }
  return <section className="admin-table-card newsroom">
    <div className="admin-table-heading"><h2>Security and audit</h2><button onClick={refresh}>Refresh</button></div>
    {error&&<p role="alert">{error}</p>}
    {data&&<>
      <p>{data.jobs} ingestion jobs need review · {data.uncovered.length} desks without a dedicated editor</p>
      <p>{data.uncovered.join(", ")}</p>
      <details><summary>Full access ({data.privileged.length})</summary>
        {data.privileged.map(u=><p key={u._id}>{u.name} · {roleName[u.role]}</p>)}</details>
      <details><summary>Unexpired sessions ({data.sessions.length})</summary>
        {data.sessions.map((row,i)=><div className="nr-row" key={i}><div>{row.user?.name||"Removed account"}
          <small>Expires {new Date(row.expiresAt).toLocaleString()}</small></div>
          {row.user&&<button onClick={()=>revoke(row.user!)}>Sign out all devices</button>}</div>)}</details>
      <details><summary>Recent account and ingestion events</summary>
        {data.events.map(e=><p key={e._id}>{new Date(e.createdAt).toLocaleString()} · {e.actor?.name||"Unverified"} · {e.action}</p>)}</details>
    </>}
  </section>
}

function IntegrationPanel() {
  const [page, setPage] = useState(1);
  const [showSync, setShowSync] = useState(false);
  const [reporters, setR] = useState<any[]>([]),
    [jobs, setJ] = useState<any[]>([]),
    [note, setN] = useState("");
  const load = () => {
    api<any[]>("/reporters").then(setR);
    api<any[]>("/ingestion/status").then(setJ);
  };
  useEffect(load, []);
  const reporter = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    await api("/reporters", {
      method: "POST",
      body: JSON.stringify({
        name: f.get("name"),
        email: f.get("email"),
        active: true,
      }),
    });
    setN("Reporter allowlist entry added.");
    form.reset();
    load();
  };
  return (
    <section className="admin-table-card">
      <div className="admin-table-heading"><div><h2>Approved reporters</h2><p>Reporters who can submit stories by email.</p></div><button onClick={() => setShowSync(true)}>View sync status</button></div>
      <FloatingNotice message={note} error={false} dismiss={() => setN("")} />
      <form className="userform" onSubmit={reporter}>
        <input required name="name" placeholder="Reporter name" />
        <input
          required
          name="email"
          type="email"
          placeholder="Approved sender email"
        />
        <button>Add reporter</button>
      </form>
      <div className="admin-table-scroll"><table><thead><tr><th>Name</th><th>Email</th><th>Status</th></tr></thead><tbody>{reporters.slice((page - 1) * 10, page * 10).map((x) => <tr key={x._id}><td>{x.name}</td><td>{x.email}</td><td>{x.active ? "Active" : "Inactive"}</td></tr>)}</tbody></table></div>
      <Pagination page={page} pages={Math.ceil(reporters.length / 10)} total={reporters.length} onPageChange={setPage} />
      {showSync && (
        <AdminModal title="Sync status" onClose={() => setShowSync(false)}>
          <h2>Sync status</h2><p>Recent Gmail ingestion activity</p>{jobs.length === 0 && <p>No sync activity yet.</p>}{jobs.map((x) => (
        <p className="sideitem" key={x._id}>
          <b>{x.status}</b>
          <small>{x.safeError || x.lastSuccessAt || "No detail"}</small>
          {x.status!=="success"&&<button onClick={async()=>{
            try{await api("/ingestion/jobs/"+x._id+"/retry",{method:"POST"});load()}
            catch(e){setN((e as Error).message)}
          }}>Flag for manual retry</button>}
        </p>
      ))}
        </AdminModal>
      )}
    </section>
  );
}
function Settings({ u }: { u: Person }) {
  const [desks, setD] = useState<Desk[]>([]);
  useEffect(() => {
    api<Desk[]>("/desks").then(setD);
  }, []);
  const allowed = desks
    .filter((d) => hasFullAccess(u.role) || u.desks?.includes(d._id))
    .map((d) => d.name);
  return (
    <>
      <section className="pagehead">
        <div>
          <p>Personal settings</p>
          <h1>Your CMS access</h1>
        </div>
      </section>
      <section className="settings-card">
        <div className="settings-avatar">{u.initials}</div>
        <div>
          <h2>{u.name}</h2>
          <p>@{u.username}</p>
          <p>{u.email || "Approved Google account"}</p>
          <span className="rolechip">{roleName[u.role]}</span>
        </div>
        <div className="settings-access">
          <h3>Permitted desks</h3>
          {allowed.length ? (
            allowed.map((d) => <span key={d}>{d}</span>)
          ) : (
            <p className="muted">
              No desk is assigned. Ask MIS to assign access before editing a
              story.
            </p>
          )}
          <p className="hint">
            Google verifies your identity. Your role and desk access are
            controlled by MIS.
          </p>
        </div>
      </section>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <Shell />
  </BrowserRouter>,
);
