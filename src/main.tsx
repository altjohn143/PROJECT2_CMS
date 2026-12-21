import React, { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useParams,
} from "react-router-dom";
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import "./styles.css";
import "./mailroom-fix.css";
import "./login.css";
const useEffect = (
  effect: () => void | Promise<void> | (() => void),
  deps?: React.DependencyList,
) =>
  React.useEffect(() => {
    const result = effect();
    return typeof result === "function" ? result : undefined;
  }, deps);
type Role = "editor" | "layout" | "management" | "admin";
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
  id: string;
  name: string;
  email?: string;
  role: Role;
  initials: string;
  desks?: string[];
};
type Story = {
  id: string;
  dbId: string;
  headline: string;
  desk: string;
  deskId: string;
  reporter: string;
  stage: Stage;
  priority: "High" | "Normal" | "Low";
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
    version: number;
    editor: string;
    createdAt: string;
    changeNote?: string;
  }[];
  attachmentFiles?: { _id: string; originalName: string; bytes: number }[];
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
};
const stages: Stage[] = [
  "Received",
  "Pending Desk Assignment",
  "Desk Review",
  "Under Editing",
  "Revision Requested",
  "Resubmitted / Under Review",
  "Editorially Approved",
  "Assigned to Layout",
  "Layout In Progress",
  "Layout Submitted",
  "Final Review",
  "Ready for Publication",
  "Published / Archived",
  "Rejected",
  "Withdrawn",
];
const boardStages: Stage[] = [
  "Received",
  "Desk Review",
  "Under Editing",
  "Revision Requested",
  "Editorially Approved",
  "Layout In Progress",
  "Final Review",
  "Ready for Publication",
  "Published / Archived",
];
const roleName: Record<Role, string> = {
  editor: "Editor",
  layout: "Layout artist",
  management: "Management",
  admin: "MIS administrator",
};
const api = async <T,>(p: string, i?: RequestInit): Promise<T> => {
  const r = await fetch("/api" + p, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    ...i,
  });
  if (!r.ok) {
    const e = await r.json().catch(() => ({ error: "Request failed." }));
    throw new Error(e.error);
  }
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
function Login({ done }: { done: (p: Person) => void }) {
  const id = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!id) return;
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => {
      window.google?.accounts.id.initialize({
        client_id: id,
        callback: async ({ credential }) => {
          try {
            const r = await api<{
              user: { id: string; name: string; role: Role };
            }>("/auth/google", {
              method: "POST",
              body: JSON.stringify({ idToken: credential }),
            });
            done({ ...r.user, initials: initials(r.user.name) });
          } catch (e) {
            setErr(e instanceof Error ? e.message : "Sign-in failed");
          }
        },
      });
      const el = document.getElementById("google-login");
      if (el)
        window.google?.accounts.id.renderButton(el, {
          theme: "outline",
          size: "large",
          text: "signin_with",
          width: 280,
        });
    };
    document.head.append(s);
    return () => s.remove();
  }, [id]);
  return (
    <main className="login">
      <div>
        <Link className="brand" to="/">
          <span>MBI</span> Newsroom
        </Link>
        <h1>Staff sign-in</h1>
        <p>Use your approved Google account.</p>
        <div id="google-login" />
        {err && <p className="notice">{err}</p>}
      </div>
    </main>
  );
}
function Status({ stage }: { stage: Stage }) {
  return (
    <span
      className={"status " + stage.toLowerCase().replaceAll(/[^a-z]+/g, "-")}
    >
      {stage}
    </span>
  );
}
function Shell() {
  const [u, setU] = useState<Person>();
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
      .catch(() => undefined);
  }, []);
  if (!u) return <Login done={setU} />;
  const out = async () => {
    await api("/auth/logout", { method: "POST" });
    setU(undefined);
  };
  const links =
    u.role === "editor"
      ? [
          ["Submissions", "/submissions"],
          ["Workflow", "/board"],
        ]
      : u.role === "layout"
        ? [["Layout workspace", "/layout"]]
        : u.role === "management"
          ? [
              ["Workflow", "/board"],
              ["Reports", "/reports"],
            ]
          : [
              ["Workflow", "/board"],
              ["Reports", "/reports"],
              ["MIS admin", "/admin"],
            ];
  return (
    <>
      <header>
        <Link to="/" className="brand">
          <span>MBI</span> Newsroom
        </Link>
        <nav>
          <Link to="/">Overview</Link>
          {links.map(([label, path]) => (
            <Link key={path} to={path}>
              {label}
            </Link>
          ))}
          <Link to="/settings">Settings</Link>
        </nav>
        <button className="signout" onClick={out}>
          Sign out
        </button>
        <div className="avatar">{u.initials}</div>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Dashboard u={u} />} />
          <Route
            path="/submissions"
            element={
              u.role === "layout" ? <Navigate to="/layout" /> : <Submissions />
            }
          />
          <Route path="/stories/:id" element={<StoryPage u={u} />} />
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
              ["management", "admin"].includes(u.role) ? (
                <Reports />
              ) : (
                <Navigate to="/" />
              )
            }
          />
          <Route
            path="/admin"
            element={u.role === "admin" ? <Admin u={u} /> : <Navigate to="/" />}
          />
          <Route path="/settings" element={<Settings u={u} />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
    </>
  );
}
function Dashboard({ u }: { u: Person }) {
  const [d, setD] = useState<any>();
  useEffect(() => {
    api<any>("/dashboard").then(setD);
  }, []);
  if (!d) return <div className="loading">Loading newsroom…</div>;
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
    </>
  );
}
function Submissions() {
  const [rows, setRows] = useState<Story[]>([]),
    [q, setQ] = useState(""),
    [stage, setStage] = useState("");
  const load = () =>
    api<{ items: Story[] }>(
      "/stories?limit=50" +
        (q ? "&q=" + encodeURIComponent(q) : "") +
        (stage ? "&stage=" + encodeURIComponent(stage) : ""),
    ).then((r) => setRows(r.items));
  useEffect(load, [stage]);
  return (
    <>
      <section className="pagehead">
        <div>
          <p>Submission desk</p>
          <h1>Incoming stories</h1>
        </div>
        <div className="filterbar">
          <input
            placeholder="Search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && load()}
          />
          <select value={stage} onChange={(e) => setStage(e.target.value)}>
            <option value="">All stages</option>
            {stages.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
      </section>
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
            <Status stage={s.stage} />
            <span>{date(s.dueDate)}</span>
          </Link>
        ))}
      </div>
    </>
  );
}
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
          "Heading",
          () => e.chain().focus().toggleHeading({ level: 2 }).run(),
          e.isActive("heading", { level: 2 }),
        ],
        [
          "List",
          () => e.chain().focus().toggleBulletList().run(),
          e.isActive("bulletList"),
        ],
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
function StoryPage({ u }: { u: Person }) {
  const { id } = useParams();
  const [s, setS] = useState<Story>(),
    [people, setP] = useState<Staff[]>([]),
    [desks, setD] = useState<Desk[]>([]),
    [note, setN] = useState(""),
    [comment, setC] = useState(""),
    [feedback, setF] = useState("");
  const ed = useEditor({
    extensions: [StarterKit],
    content: "<p></p>",
    editorProps: { attributes: { class: "tiptap-content" } },
  });
  const load = () => {
    api<Story>("/stories/" + id).then((x) => {
      setS(x);
      if (ed && !ed.isFocused) ed.commands.setContent(x.body || "<p></p>");
    });
    api<Staff[]>("/people")
      .then(setP)
      .catch(() => undefined);
    api<Desk[]>("/desks")
      .then(setD)
      .catch(() => undefined);
  };
  useEffect(load, [id, ed]);
  const save = async (auto = false) => {
    if (!s || !ed) return;
    try {
      const next = await api<Story>("/stories/" + s.id, {
        method: "PATCH",
        body: JSON.stringify({
          headline: s.headline,
          body: ed.getHTML(),
          summary: s.summary,
          category: s.category,
          priority: s.priority,
          dueDate: s.dueDate || null,
          editor: s.editorId || undefined,
          layoutArtist: s.layoutArtistId || undefined,
          desk: s.deskId,
          labels: [],
          expectedVersion: s.versions,
          changeNote: auto ? "Autosaved editorial draft" : "Editorial update",
        }),
      });
      setS({ ...s, ...next, body: ed.getHTML() });
      if (!auto) setN("Version saved.");
    } catch (e) {
      setN(e instanceof Error ? e.message : "Save failed");
    }
  };
  useEffect(() => {
    if (!ed || !s) return;
    const t = window.setTimeout(() => {
      if (ed.getHTML() !== s.body && u.role === "editor") save(true);
    }, 1500);
    return () => clearTimeout(t);
  }, [ed?.getHTML(), s?.id]);
  const move = async (stage: Stage) => {
    if (!s) return;
    try {
      const x = await api<Story>("/stories/" + s.id + "/transition", {
        method: "POST",
        body: JSON.stringify({ stage }),
      });
      setS({ ...s, ...x });
      setN("Workflow updated.");
    } catch (e) {
      setN(e instanceof Error ? e.message : "Transition blocked.");
    }
  };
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
      setN("Revision request queued for Gmail delivery.");
      load();
    }
  };
  if (!s) return <div className="loading">Loading story…</div>;
  return (
    <>
      <div className="crumb">
        <Link to="/submissions">Submissions</Link> / {s.id}
      </div>
      {note && <p className="notice">{note}</p>}
      <section className="storytop">
        <div>
          <Status stage={s.stage} />
          <input
            className="headline-input"
            disabled={u.role !== "editor"}
            value={s.headline}
            onChange={(e) => setS({ ...s, headline: e.target.value })}
          />
          <p>
            {s.desk} · submitted by {s.reporter}
          </p>
        </div>
        <div className="story-actions">
          {u.role === "editor" && (
            <button onClick={() => save()}>Save version</button>
          )}
          <select
            value=""
            onChange={(e) => e.target.value && move(e.target.value as Stage)}
          >
            <option value="">Move story…</option>
            {stages
              .filter((x) => x !== s.stage)
              .map((x) => (
                <option key={x}>{x}</option>
              ))}
          </select>
        </div>
      </section>
      <section className="story-workspace">
        <article>
          <Tools e={ed} />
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
            <label>
              Category
              <input
                disabled={u.role !== "editor"}
                value={s.category}
                onChange={(e) => setS({ ...s, category: e.target.value })}
              />
            </label>
            <label>
              Priority
              <select
                disabled={u.role !== "editor"}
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
                disabled={u.role !== "editor"}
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
            <label>
              Desk
              <select
                disabled={u.role !== "editor"}
                value={s.deskId}
                onChange={(e) =>
                  setS({
                    ...s,
                    deskId: e.target.value,
                    desk:
                      desks.find((d) => d._id === e.target.value)?.name ||
                      s.desk,
                  })
                }
              >
                {desks.map((d) => (
                  <option key={d._id} value={d._id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Editor
              <select
                disabled={u.role !== "editor"}
                value={s.editorId}
                onChange={(e) => setS({ ...s, editorId: e.target.value })}
              >
                <option value="">Unassigned</option>
                {people
                  .filter((p) => p.role === "editor" && p.active)
                  .map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Layout artist
              <select
                disabled={u.role !== "editor"}
                value={s.layoutArtistId}
                onChange={(e) => setS({ ...s, layoutArtistId: e.target.value })}
              >
                <option value="">Unassigned</option>
                {people
                  .filter((p) => p.role === "layout" && p.active)
                  .map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </label>
          </section>
          <section className="meta-panel">
            <h2>Source package</h2>
            <p className="sideitem">Original submission preserved</p>
            {s.attachmentFiles?.map((x) => (
              <p className="sideitem" key={x._id}>
                {x.originalName}
                <small>{Math.ceil(x.bytes / 1024)} KB</small>
              </p>
            ))}
          </section>
          <section className="meta-panel">
            <h2>Revision history</h2>
            {s.revisions?.map((x) => (
              <p className="sideitem" key={x.version}>
                v{x.version} · {x.editor}
                <small>{x.changeNote}</small>
              </p>
            ))}
          </section>
        </aside>
      </section>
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
        {u.role === "editor" && (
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
  const { attributes, listeners, setNodeRef, transform } = useDraggable({
    id: s.id,
  });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className="card"
      style={{
        transform: transform
          ? `translate(${transform.x}px,${transform.y}px)`
          : undefined,
      }}
    >
      <Status stage={s.stage} />
      <Link to={"/stories/" + s.id}>
        <h3>{s.headline}</h3>
      </Link>
      <p>
        {s.desk} · {s.assignee || "Unassigned"}
      </p>
    </div>
  );
}
function Lane({ stage, rows }: { stage: Stage; rows: Story[] }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  return (
    <section ref={setNodeRef} className={"lane " + (isOver ? "over" : "")}>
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
    [note, setN] = useState("");
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );
  const load = () =>
    api<{ items: Story[] }>("/stories?limit=50").then((x) => setRows(x.items));
  useEffect(load, []);
  const end = async (e: DragEndEvent) => {
    const s = rows.find((x) => x.id === e.active.id),
      to = String(e.over?.id || "") as Stage;
    if (!s || !to || s.stage === to) return;
    try {
      const n = await api<Story>("/stories/" + s.id + "/transition", {
        method: "POST",
        body: JSON.stringify({ stage: to }),
      });
      setRows((r) => r.map((x) => (x.id === s.id ? { ...x, ...n } : x)));
    } catch (x) {
      setN(x instanceof Error ? x.message : "Transition blocked");
      load();
    }
  };
  return (
    <>
      <section className="pagehead">
        <div>
          <p>Workflow</p>
          <h1>Production board</h1>
        </div>
        <span className="rolechip">{roleName[u.role]}</span>
      </section>
      {note && <p className="notice">{note}</p>}
      <DndContext sensors={sensors} onDragEnd={end}>
        <div className="board">
          {boardStages.map((x) => (
            <Lane key={x} stage={x} rows={rows.filter((s) => s.stage === x)} />
          ))}
        </div>
      </DndContext>
      <p className="hint">Drops are always verified by the backend.</p>
    </>
  );
}
function Layout({ u }: { u: Person }) {
  const [rows, setRows] = useState<Story[]>([]),
    [s, setS] = useState<Story>(),
    [out, setO] = useState<Output[]>([]),
    [note, setN] = useState("");
  const load = () =>
    api<Story[]>("/layout/queue").then((x) => {
      setRows(x);
      if (!s && x[0]) setS(x[0]);
    });
  useEffect(load, []);
  useEffect(() => {
    if (s)
      api<Output[]>("/stories/" + s.id + "/layout-outputs")
        .then(setO)
        .catch(() => setO([]));
  }, [s?.id]);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!s) return;
    const f = new FormData(e.currentTarget);
    try {
      await api("/stories/" + s.id + "/layout-outputs", {
        method: "POST",
        body: JSON.stringify({
          driveId: f.get("driveId"),
          name: f.get("name"),
          mimeType: f.get("mimeType"),
          kind: f.get("kind"),
          note: f.get("note"),
        }),
      });
      setN("Layout reference submitted.");
      e.currentTarget.reset();
      load();
      api<Output[]>("/stories/" + s.id + "/layout-outputs").then(setO);
    } catch (x) {
      setN(x instanceof Error ? x.message : "Submission failed");
    }
  };
  const decision = async (o: Output, approved: boolean) => {
    await api("/layout-outputs/" + o._id + "/decision", {
      method: "POST",
      body: JSON.stringify({ approved }),
    });
    setN(approved ? "Proof approved." : "Revision requested.");
    if (s) api<Output[]>("/stories/" + s.id + "/layout-outputs").then(setO);
  };
  return (
    <>
      <section className="pagehead">
        <div>
          <p>Layout desk</p>
          <h1>Approved stories & proofs</h1>
        </div>
      </section>
      {note && <p className="notice">{note}</p>}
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
                {x.desk} · {x.attachments} assets
              </span>
            </button>
          ))}
        </aside>
        <article className="layout-detail">
          {s && (
            <>
              <Status stage={s.stage} />
              <h2>{s.headline}</h2>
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
                  </span>
                  {["editor", "management"].includes(u.role) &&
                    o.status === "submitted" && (
                      <span>
                        <button onClick={() => decision(o, true)}>
                          Approve
                        </button>
                        <button
                          className="quiet"
                          onClick={() => decision(o, false)}
                        >
                          Request revision
                        </button>
                      </span>
                    )}
                </div>
              ))}
              {u.role === "layout" && (
                <form className="layout-form" onSubmit={submit}>
                  <h3>Submit proof or final file</h3>
                  <input required name="name" placeholder="File name" />
                  <input
                    required
                    name="driveId"
                    placeholder="Controlled Drive file ID"
                  />
                  <input
                    required
                    name="mimeType"
                    defaultValue="application/pdf"
                  />
                  <select name="kind">
                    <option value="proof">Proof</option>
                    <option value="final">Final publication file</option>
                  </select>
                  <textarea name="note" placeholder="Production note" />
                  <button>Submit layout reference</button>
                  <p className="hint">
                    Registers the controlled Drive file without duplicating
                    media in MongoDB.
                  </p>
                </form>
              )}
            </>
          )}
        </article>
      </section>
    </>
  );
}
function Reports() {
  const [rows, setRows] = useState<any[]>([]),
    [q, setQ] = useState("");
  const load = () =>
    api<{ items: any[] }>(
      "/activity?limit=50" + (q ? "&q=" + encodeURIComponent(q) : ""),
    ).then((x) => setRows(x.items));
  useEffect(load, []);
  return (
    <>
      <section className="pagehead">
        <div>
          <p>Management</p>
          <h1>Activity reports</h1>
        </div>
        <div className="filterbar">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && load()}
            placeholder="Filter action"
          />
          <a className="export" href="/api/reports/activity.csv">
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
    </>
  );
}
function Admin({ u }: { u: Person }) {
  const [users, setU] = useState<any[]>(),
    [failed, setFailed] = useState(false),
    [desks, setD] = useState<Desk[]>([]),
    [id, setId] = useState(""),
    [note, setN] = useState("");
  const load = () => {
    api<any[]>("/people").then((x) => {
      setU(x);
      setFailed(false);
      setId(current => x.some(user => user._id === current) ? current : "");
    }).catch(() => {
      setFailed(true);
      setU(undefined);
    });
    api<Desk[]>("/desks").then(setD);
  };
  useEffect(load, []);
  const person = id && users?.find((x) => x._id === id);
  const isSelf = person && (person._id === u.id ||
    (u.email && person.email?.trim().toLowerCase() === u.email.trim().toLowerCase()));
  const blocked = !person || !!isSelf;
  const placeholder = failed ? "Unable to load staff accounts"
    : !users ? "Loading staff accounts…"
    : users.length ? "Select a staff account" : "No staff accounts available";
  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!person) return;
    const f = new FormData(e.currentTarget);
    await api("/users/" + id, {
      method: "PATCH",
      body: JSON.stringify({
        name: f.get("name"),
        email: f.get("email"),
        role: f.get("role"),
        active: f.get("active") === "on",
        desks: f.getAll("desks"),
      }),
    });
    setN("Account access saved. Desk assignments take effect immediately.");
    load();
  };
  const provision = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await api("/users", {
      method: "POST",
      body: JSON.stringify({
        name: f.get("name"),
        email: f.get("email"),
        role: f.get("role"),
        desks: f.getAll("desks"),
      }),
    });
    setN("Staff account provisioned.");
    e.currentTarget.reset();
    load();
  };
  const dialog = React.useRef<HTMLDialogElement>(null);
  const submitting = React.useRef(false);
  const [action, setAction] = useState<"Archive" | "Delete">("Archive");
  const [processing, setProcessing] = useState(false);
  const [actionError, setActionError] = useState("");
  const deleting = action === "Delete";

  const ask = (next: typeof action) => {
    if (blocked || submitting.current) return;
    // Render the selected action before the browser announces the dialog.
    flushSync(() => {
      setAction(next);
      setActionError("");
    });
    dialog.current?.showModal();
  };

  const life = async (path: string, method: string) => {
    if (blocked || submitting.current || !dialog.current?.open) return;
    submitting.current = true;
    setProcessing(true);
    setActionError("");
    try {
      await api(path, { method });
      dialog.current?.close();
      setN("Account action completed.");
      setId("");
      load();
    } catch (error) {
      setActionError(error instanceof Error && error.message
        ? error.message : "Unable to complete the action. Please try again.");
    } finally {
      submitting.current = false;
      setProcessing(false);
    }
  };
  return (
    <>
      <section className="pagehead">
        <div>
          <p>MIS administration</p>
          <h1>Account access</h1>
        </div>
      </section>
      {note && <p className="notice">{note}</p>}
      <div className="admin-grid account-grid">
        <section className="admin-card">
          <h2>Manage staff account</h2>
          <select className="staff-picker" aria-label="Staff account" disabled={!users?.length} value={id} onChange={(e) => setId(e.target.value)}>
            <option value="">{placeholder}</option>
            {users?.map((x) => (
              <option value={x._id} key={x._id}>
                {x.name} — {x.email}
              </option>
            ))}
          </select>
          <div role="status">
            {failed && <button type="button" onClick={load}>Retry loading accounts</button>}
            {users?.length === 0 && <p>Use Add staff account to create the first account.</p>}
            {isSelf && <p>You cannot archive or delete your own account.</p>}
          </div>
          {person && (
            <form className="userform" key={id} onSubmit={save}>
              <input name="name" defaultValue={person.name} />
              <input name="email" type="email" defaultValue={person.email} />
              <select name="role" defaultValue={person.role}>
                {Object.entries(roleName).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              <fieldset>
                <legend>Permitted desks</legend>
                {desks.map((d) => (
                  <label key={d._id}>
                    <input
                      name="desks"
                      type="checkbox"
                      value={d._id}
                      defaultChecked={person.desks?.some(
                        (x: any) => String(x._id || x) === d._id,
                      )}
                    />
                    {d.name}
                  </label>
                ))}
              </fieldset>
              <label>
                <input
                  name="active"
                  type="checkbox"
                  defaultChecked={person.active}
                />{" "}
                Active account
              </label>
              <button>Save account access</button>
            </form>
          )}
          <div className="account-actions">
            <button disabled={blocked} onClick={() => ask("Archive")}>
              Archive
            </button>
            <button disabled={blocked} onClick={() => ask("Delete")}>
              Delete
            </button>
          </div>
          <dialog
            ref={dialog}
            className="staff-confirm"
            data-action={action}
            aria-labelledby="staff-confirm-title"
            aria-describedby="staff-confirm-description"
            onCancel={(event) => {
              if (submitting.current) event.preventDefault();
            }}
          >
            <h2 id="staff-confirm-title">{action} staff account?</h2>
            <p id="staff-confirm-description">
              {deleting ? (
                <>Permanently delete the account for <strong>{person?.name}</strong>?
                  This cannot be undone. Accounts with editorial history must be archived instead.</>
              ) : (
                <>Archiving <strong>{person?.name}</strong> disables their access to MBI Newsroom.
                  Their account and editorial history will be kept.</>
              )}
            </p>
            {actionError && <p role="alert">{actionError}</p>}
            <div className="staff-confirm-buttons">
              <button
                type="button"
                disabled={processing}
                onClick={() => dialog.current?.close()}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={blocked || processing}
                onClick={() => deleting
                  ? life("/users/" + id, "DELETE")
                  : life("/users/" + id + "/archive", "POST")}
              >
                <span role="status">
                  {processing ? (deleting ? "Deleting…" : "Archiving…") : "Confirm " + action}
                </span>
              </button>
            </div>
          </dialog>
        </section>
        <section className="admin-card">
          <h2>Add staff account</h2>
          <form className="userform" onSubmit={provision}>
            <input required name="name" placeholder="Full name" />
            <input
              required
              name="email"
              type="email"
              placeholder="Google email"
            />
            <select name="role">
              <option value="editor">Editor</option>
              <option value="layout">Layout artist</option>
              <option value="management">Management</option>
              <option value="admin">MIS administrator</option>
            </select>
            <fieldset>
              <legend>Initial desk access</legend>
              {desks.map((d) => (
                <label key={d._id}>
                  <input name="desks" type="checkbox" value={d._id} />
                  {d.name}
                </label>
              ))}
            </fieldset>
            <button>Provision account</button>
          </form>
        </section>
        <IntegrationPanel />
      </div>
    </>
  );
}
function IntegrationPanel() {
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
    const f = new FormData(e.currentTarget);
    await api("/reporters", {
      method: "POST",
      body: JSON.stringify({
        name: f.get("name"),
        email: f.get("email"),
        active: true,
      }),
    });
    setN("Reporter allowlist entry added.");
    e.currentTarget.reset();
    load();
  };
  return (
    <section className="admin-card">
      <h2>Reporter & Gmail integration</h2>
      {note && <p className="notice">{note}</p>}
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
      {reporters.map((x) => (
        <p className="sideitem" key={x._id}>
          <b>{x.name}</b>
          <small>
            {x.email} · {x.active ? "Active" : "Inactive"}
          </small>
        </p>
      ))}
      <h3>Sync status</h3>
      {jobs.map((x) => (
        <p className="sideitem" key={x._id}>
          <b>{x.status}</b>
          <small>{x.safeError || x.lastSuccessAt || "No detail"}</small>
        </p>
      ))}
    </section>
  );
}
function Settings({ u }: { u: Person }) {
  const [desks, setD] = useState<Desk[]>([]);
  useEffect(() => {
    api<Desk[]>("/desks").then(setD);
  }, []);
  const allowed = desks
    .filter((d) => u.desks?.includes(d._id))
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
