import {matchingStages,workflowLabels} from "../src/workflow.js";
import {randomUUID} from "node:crypto";
import { LoginSession } from "./models.js";
import {endSession} from "./auth.js";
import {restoreNewsroom,newsroomRoutes,Category,record,notifyDesk} from "./newsroom.js";
import "dotenv/config";
import { fullAccessRoles, hasFullAccess } from "../src/access.js";
import { dictionary, replaceDictionary } from "./dictionary.js";
import { parseRules, scanner } from "../src/scrubber.js";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { storySearchConditions } from "./storySearch.js";
import { rateLimit } from "express-rate-limit";
import cookieParser from "cookie-parser";
import { z } from "zod";
import mongoose from "mongoose";
import { connectDatabase } from "./db.js";
import { provisionBootstrapAdmin, seedDemo } from "./seed.js";
import {
  Attachment,
  Comment,
  EditorialDesk,
  Notification,
  Story,
  StoryRevision,
  Submission,
  User,
  WorkflowEvent,
  ActivityLog,
  IngestionJob,
  LayoutOutput,
  EmailOutbox,
  ReporterProfile,
  stages,
  type Stage,
} from "./models.js";
import {
  allow,
  googleSignIn,
  issueSession,
  requireAuth,
  type StaffRequest,
} from "./auth.js";
import { canTransition } from "./policy.js";
import { ingest, validSignature } from "./ingestion.js";
import { simulatedSubmission } from "./fixtures.js";
if(process.env.NODE_ENV==="production" && (process.env.DEMO_MODE==="true" || !process.env.SESSION_SECRET || !process.env.GOOGLE_CLIENT_ID || !process.env.CORS_ORIGIN))
  throw Error("Production requires Google sign-in, session secret, explicit origins and demo mode off.");
export const app = express();
const origins = (process.env.CORS_ORIGIN || "http://localhost:5173").split(",");
app.use(
  helmet({
    crossOriginResourcePolicy: false,
    // Google Identity Services opens a sign-in popup and requires postMessage access.
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
  }),
  cors({ origin: origins, credentials: true }),
  express.json({
    // Layout proof uploads are base64 encoded and limited again at the route.
    limit: "12mb",
    verify: (q: any, _s, buf) => {
      q.rawBody = buf.toString("utf8");
    },
  }),
  cookieParser(),
  rateLimit({
    windowMs: 60000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
  }),
);
const ar = (f: Function) => (q: any, s: any, n: any) =>
  Promise.resolve(f(q, s, n)).catch(n);
const parse = (x: z.ZodTypeAny, v: any, s: any): any => {
  const r = x.safeParse(v);
  if (!r.success) {
    s.status(400).json({
      error: "Invalid request.",
      details: r.error.issues.map((i) => i.message),
    });
    return null;
  }
  return r.data;
};
const view = (x: any) => ({
  id: x.publicId,
  dbId: String(x._id),
  kicker: x.kicker || "",
  headline: x.headline,
  deck: x.deck || "",
  byline: x.byline || x.reporter?.name || "",
  desk: x.desk?.name || "",
  deskId: String(x.desk?._id || x.desk || ""),
  reporter: x.reporter?.name || "",
  reporterEmail: x.reporter?.email || "",
  received: x.createdAt,
  stage: x.stage,
  priority: x.priority,
  advisoryState:x.advisoryState || (x.storyType==="Advisory"?"Received":undefined),
  expectedAt:x.expectedAt, reservedPage:x.reservedPage, fullReceivedAt:x.fullReceivedAt,
  storyType: x.storyType || "Full Story",
  category: x.category || "General",
  labels: x.labels || [],
  dueDate: x.dueDate,
  body: x.body,
  editorId: String(x.editor?._id || x.editor || ""),
  layoutArtistId: String(x.layoutArtist?._id || x.layoutArtist || ""),
  assignee: x.editor?.name || x.layoutArtist?.name,
  attachments: x.attachmentCount || 0,
  versions: x.currentVersion,
  summary: x.summary,
});
const validStaffSetup = async (role: string, deskIds: string[], s: any) => {
  const unique = [...new Set(deskIds.map(String))];
  if (["editor", "layout"].includes(role) && !unique.length) {
    s.status(400).json({ error: "Editors and layout artists require at least one permitted desk." });
    return false;
  }
  if (unique.length !== deskIds.length) {
    s.status(400).json({ error: "Each permitted desk can be selected only once." });
    return false;
  }
  if (unique.length && (await EditorialDesk.countDocuments({ _id: { $in: unique } })) !== unique.length) {
    s.status(400).json({ error: "One or more selected desks are invalid." });
    return false;
  }
  return true;
};
const canRemoveAdminAccess = async (user: any) =>
  user.role !== "admin" || !user.active || Boolean(user.archivedAt) ||
  (await User.countDocuments({ role: "admin", active: true, archivedAt: { $exists: false }, _id: { $ne: user._id } })) > 0;
const isSupportedLayoutMime = (mimeType: string) =>
  mimeType === "application/pdf" ||
  mimeType === "application/zip" ||
  mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
  mimeType.startsWith("image/");
const sendLayoutFileToDrive = async (payload: {
  storyId: string;
  name: string;
  mimeType: string;
  base64: string;
}) => {
  const endpoint = process.env.LAYOUT_UPLOAD_WEB_APP_URL;
  const secret = process.env.LAYOUT_UPLOAD_SHARED_SECRET;
  if (!endpoint || !secret)
    throw Object.assign(
      new Error("Layout uploads are not configured. Ask MIS to configure the Drive upload service."),
      { status: 503 },
    );
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, secret }),
    });
  } catch {
    throw Object.assign(new Error("The controlled Drive upload service is unavailable."), { status: 503 });
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok || !result?.driveId)
    throw Object.assign(new Error(result?.error || "The controlled Drive upload was rejected."), { status: 502 });
  return result as { driveId: string; name: string; mimeType: string; bytes: number };
};
newsroomRoutes(app);
app.get("/api/scrubber", requireAuth, allow("editor", ...fullAccessRoles),
  ar(async (_q: StaffRequest, s: any) => s.json(await dictionary())));
app.put("/api/scrubber", requireAuth, allow(...fullAccessRoles),
  ar(async (q: StaffRequest, s: any) => {
    const b = parse(z.object({ entries: z.string().max(1100000), version: z.number().int().nonnegative() }), q.body, s);
    if (!b) return;
    let rules;
    try { rules = parseRules(b.entries); }
    catch (e) { return s.status(400).json({error: (e as Error).message}); }
    const saved = await replaceDictionary(b.entries, b.version, q.staff!.id);
    if (!saved) return s.status(409).json({error: "Dictionary changed. Reload before editing."});
    s.json({rules, version: saved.version});
  }));
app.get("/api/health", (_q, s) =>
  s.json({
    ok: true,
    mode: process.env.DEMO_MODE === "true" ? "demo" : "production",
  }),
);
app.post(
  "/api/ingestion/gmail",
  ar(async (q: any, s: any) => {
    const raw = q.rawBody || "";
    if (
      !validSignature(
        raw,
        String(q.header("x-mbi-timestamp") || ""),
        String(q.header("x-mbi-signature") || ""),
      )
    )
      return s.status(401).json({ error: "Invalid ingestion signature." });
    const b = parse(
      z.object({
        messageId: z.string().min(1).max(255),
        threadId: z.string().max(255),
        sender: z.object({
          name: z.string().max(160),
          email: z.string().email(),
        }),
        subject: z.string().min(1).max(180),
        body: z.string().max(150000),
        receivedAt: z.string().datetime(),
        attachments: z
          .array(
            z.object({
              sourceAttachmentId: z.string().min(1),
              name: z.string().min(1).max(255),
              mimeType: z.string().max(150),
              bytes: z.number().int().min(0).max(52428800),
              kind: z.enum([
                "image",
                "document",
                "audio",
                "video",
                "archive",
                "link",
                "other",
              ]),
              driveId: z.string().optional(),
              checksum: z.string().optional(),
              accessStatus: z
                .enum(["pending", "approved", "missing", "blocked"])
                .optional(),
            }),
          )
          .max(20),
      }),
      q.body,
      s,
    );
    if (!b) return;
    const outcome = await ingest(b);
    s.status(outcome.triage ? 202 : 200).json(outcome);
  }),
);
app.post(
  "/api/ingestion/mock",
  requireAuth,
  allow(...fullAccessRoles),
  ar(async (_q: any, s: any) => {
    if (process.env.DEMO_MODE !== "true") return s.status(404).end();
    s.json(await ingest(simulatedSubmission));
  }),
);
app.get(
  "/api/ingestion/status",
  requireAuth,
  allow(...fullAccessRoles),
  ar(async (_q: any, s: any) =>
    s.json(await IngestionJob.find().sort({ updatedAt: -1 }).limit(50)),
  ),
);
app.post(
  "/api/auth/google",
  ar(async (q: any, s: any) => {
    // A failed account switch must never leave the preceding user's session active.
    await endSession(q,s);
    const b = parse(z.object({ idToken: z.string().min(20) }), q.body, s);
    if (!b) return;
    const u = await googleSignIn(b.idToken, s).catch(async error=>{
      await ActivityLog.create({action:"auth.failed",targetType:"User"});
      throw error;
    });
    s.json({
      user: { id: String(u._id), name: u.name, role: u.role, email: u.email },
    });
  }),
);
app.post(
  "/api/auth/demo",
  ar(async (q: any, s: any) => {
    if (process.env.DEMO_MODE !== "true") return s.status(404).end();
    const b = parse(z.object({ email: z.string().email() }), q.body, s);
    if (!b) return;
    if (!["mara","luca","ana","ivo"].some(name => b.email === name + "@example.test"))
      return s.status(403).json({error:"Use Google sign-in for staff accounts."});
    const u = await User.findOneAndUpdate({ email: b.email, active: true, archivedAt: {$exists:false} },
      {$set:{lastLoginAt:new Date()}}, {new:true});
    if (!u) return s.status(403).json({ error: "Demo user is not approved." });
    await issueSession(s, u);
    s.json({
      user: { id: String(u._id), name: u.name, role: u.role, email: u.email },
    });
  }),
);
app.post("/api/auth/username", requireAuth, ar(async (q: StaffRequest, s: any) => {
  const username = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,29}$/).safeParse(q.body?.username);
  if (!username.success) return s.status(400).json({error:"Enter a valid username."});
  try {
    const user = await User.findOneAndUpdate({_id:q.staff!.id, active:true, username:null},
      {$set:{username:username.data}}, {new:true});
    if (!user) return s.status(409).json({error:"Username already set. Refresh to continue."});
    s.json({username:user.username});
  } catch (e:any) {
    if (e.code === 11000) return s.status(409).json({error:"Username already taken. Choose another."});
    throw e;
  }
}));
app.get("/api/security",requireAuth,allow(...fullAccessRoles),async(_q,s)=>{
  const sessions=await LoginSession.find({expiresAt:{$gt:new Date()}}).select("user createdAt expiresAt -_id").populate("user","name role").sort({createdAt:-1});
  const events=await ActivityLog.find({action:/^(auth|user|ingestion)\./}).populate("actor","name").sort({createdAt:-1}).limit(50);
  const staff=await User.find({active:true}).select("name role desks");
  const desks=await EditorialDesk.find();
  const uncovered=desks.filter(d=>!staff.some(u=>u.role==="editor"&&u.desks.map(String).includes(String(d._id)))).map(d=>d.name);
  const jobs=await IngestionJob.countDocuments({status:{$in:["failed","triage"]}});
  s.json({sessions,events,uncovered,jobs,privileged:staff.filter(u=>hasFullAccess(u.role))});
});
app.post("/api/security/:id/revoke",requireAuth,allow(...fullAccessRoles),async(q:StaffRequest,s)=>{
  if(!mongoose.isValidObjectId(q.params.id))return s.status(400).end();
  await LoginSession.deleteMany({user:q.params.id});
  await ActivityLog.create({actor:q.staff!.id,action:"auth.revoked",targetType:"User",target:q.params.id});
  s.status(204).end();
});
app.post("/api/auth/logout", async (q, s) => {
  await endSession(q,s);
  s.status(204).end();
});
app.get("/api/auth/me", requireAuth, (q: StaffRequest, s) =>
  s.json({ user: q.staff }),
);
app.get(
  "/api/people",
  requireAuth,
  allow(...fullAccessRoles),
  ar(async (_q: any, s: any) =>
    s.json(
      await User.find()
        .populate("desks", "name slug")
        .select("name email role desks active createdAt username lastLoginAt")
        .sort({ name: 1 }),
    ),
  ),
);
app.get(
  "/api/assignees",
  requireAuth,
  allow("editor", ...fullAccessRoles),
  ar(async (q: StaffRequest, s: any) => {
    const b = parse(z.object({ desk: z.string().min(1) }), q.query, s);
    if (!b) return;
    if (q.staff!.role === "editor" && !q.staff!.desks.includes(b.desk))
      return s.status(403).json({ error: "Not permitted for this desk." });
    s.json(
      await User.find({
        active: true,
        archivedAt: { $exists: false },
        $or: [{role: { $in: [...fullAccessRoles] }}, {role: { $in: ["editor", "layout"] }, desks: b.desk}],
      })
        .select("name role desks active")
        .sort({ name: 1 }),
    );
  }),
);
app.post(
  "/api/users",
  requireAuth,
  allow(...fullAccessRoles),
  ar(async (q: StaffRequest, s: any) => {
    const b = parse(
      z.object({
        name: z.string().trim().min(2).max(120),
        email: z.string().email(),
        role: z.enum(["editor", "layout", "executive", "admin"]),
        desks: z.array(z.string()).max(20),
      }),
      q.body,
      s,
    );
    if (!b) return;
    if (!(await validStaffSetup(b.role, b.desks, s))) return;
    const email = b.email.toLowerCase();
    if (await User.exists({ email }))
      return s.status(409).json({ error: "A staff account already exists for this Google email." });
    const user = await User.create({
      ...b,
      email,
      active: true,
    });
    await ActivityLog.create({
      actor: q.staff!.id,
      action: "user.provisioned",
      targetType: "User",
      target: user._id,
      safeMetadata: { role: b.role, deskCount: b.desks.length },
    });
    s.status(201).json(user);
  }),
);
app.patch(
  "/api/users/:id",
  requireAuth,
  allow(...fullAccessRoles),
  ar(async (q: StaffRequest, s: any) => {
    const b = parse(
      z.object({
        name: z.string().trim().min(2).max(120).optional(),
        email: z.string().email().optional(),
        role: z.enum(["editor", "layout", "executive", "admin"]).optional(),
        desks: z.array(z.string()).max(20).optional(),
        active: z.boolean().optional(),
      }),
      q.body,
      s,
    );
    if (!b) return;
    const current = await User.findById(q.params.id);
    if (!current) return s.status(404).json({ error: "User not found." });
    if (q.params.id === q.staff!.id && b.active === false)
      return s
        .status(400)
        .json({ error: "You cannot deactivate your own active session." });
    if (q.params.id === q.staff!.id && b.role && b.role !== q.staff!.role)
      return s.status(400).json({ error: "You cannot change your own role." });
    const nextRole = b.role || current.role, nextDesks = b.desks || current.desks.map(String);
    if (!(await validStaffSetup(nextRole, nextDesks, s))) return;
    if (current.role === "admin" && (nextRole !== "admin" || b.active === false) && !(await canRemoveAdminAccess(current)))
      return s.status(409).json({ error: "At least one active MIS administrator must remain." });
    const update: any = { ...b };
    if (update.email) update.email = update.email.toLowerCase();
    const user = await User.findByIdAndUpdate(
      q.params.id,
      { $set: update },
      { new: true },
    );
    if(b.role!==undefined||b.active!==undefined||b.email!==undefined||b.desks!==undefined)
      await LoginSession.deleteMany({user:user._id});
    await ActivityLog.create({
      actor: q.staff!.id,
      action: "user.updated",
      targetType: "User",
      target: user._id,
      safeMetadata: { fields: Object.keys(b) },
    });
    s.json(user);
  }),
);
app.get(
  "/api/desks",
  requireAuth,
  ar(async (_q: any, s: any) =>
    s.json(await EditorialDesk.find().select("name slug")),
  ),
);
app.post(
  "/api/users/:id/archive",
  requireAuth,
  allow(...fullAccessRoles),
  ar(async (q: StaffRequest, s: any) => {
    if (q.params.id === q.staff!.id)
      return s
        .status(400)
        .json({ error: "You cannot archive your own active session." });
    const current = await User.findById(q.params.id);
    if (!current) return s.status(404).json({ error: "User not found." });
    if (!(await canRemoveAdminAccess(current)))
      return s.status(409).json({ error: "At least one active MIS administrator must remain." });
    const user = await User.findByIdAndUpdate(
      q.params.id,
      { $set: { active: false, archivedAt: new Date() } },
      { new: true },
    );
    await ActivityLog.create({
      actor: q.staff!.id,
      action: "user.archived",
      targetType: "User",
      target: user._id,
    });
    s.json(user);
  }),
);
app.delete(
  "/api/users/:id",
  requireAuth,
  allow(...fullAccessRoles),
  ar(async (q: StaffRequest, s: any) => {
    if (q.params.id === q.staff!.id)
      return s
        .status(400)
        .json({ error: "You cannot delete your own account." });
    const current = await User.findById(q.params.id);
    if (!current) return s.status(404).json({ error: "User not found." });
    if (!(await canRemoveAdminAccess(current)))
      return s.status(409).json({ error: "At least one active MIS administrator must remain." });
    const linked = await Promise.all([
      Story.countDocuments({
        $or: [{ editor: q.params.id }, { layoutArtist: q.params.id }],
      }),
      Comment.countDocuments({ author: q.params.id }),
    ]);
    if (linked.some(Boolean))
      return s
        .status(409)
        .json({
          error: "This account has editorial history. Archive it instead.",
        });
    const user = await User.findByIdAndDelete(q.params.id);
    await ActivityLog.create({
      actor: q.staff!.id,
      action: "user.deleted",
      targetType: "User",
      target: user._id,
    });
    s.status(204).end();
  }),
);
app.get(
  "/api/stories",
  requireAuth,
  ar(async (q: StaffRequest, s: any) => {
    const b = parse(
      z.object({
        q: z.string().max(120).optional(),
        stage: z.enum(stages).optional(),
        advisories:z.enum(["only","exclude"]).optional(),
        workflow: z.enum(workflowLabels).optional(),
        category:z.string().max(80).optional(),
        excludePublished: z.enum(["true", "false"]).optional(),
        desk: z.string().optional(),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(50).default(15),
      }),
      q.query,
      s,
    );
    if (!b) return;
    const f: any = {};
    if(b.category) f.category=b.category;
    if(b.advisories==="only")f.$and=[{$or:[{storyType:"Advisory"},{fullReceivedAt:{$exists:true}}]}];
    if(b.advisories==="exclude")f.storyType={$ne:"Advisory"};
    if (b.stage) f.stage = b.stage;
    else if (b.workflow) f.stage = { $in: matchingStages(b.workflow) };
    else if (b.excludePublished === "true") f.stage = { $ne: "Published / Archived" };
    if (b.desk) f.desk = b.desk;
    if (b.q?.trim()) f.$or = storySearchConditions(b.q);
    if (q.staff!.role === "layout") f.layoutArtist = q.staff!.id;
    if (q.staff!.role === "editor") f.desk = { $in: q.staff!.desks };
    const [items, total] = await Promise.all([
      Story.find(f)
        .populate("desk", "name")
        .populate("editor layoutArtist", "name")
        .sort({ updatedAt: -1 })
        .skip((b.page - 1) * b.limit)
        .limit(b.limit),
      Story.countDocuments(f),
    ]);
    const rendered = await Promise.all(
      items.map(async (x) =>
        view({
          ...x.toObject(),
          attachmentCount: await Attachment.countDocuments({ story: x._id }),
        }),
      ),
    );
    s.json({
      items: rendered,
      total,
      page: b.page,
      pages: Math.ceil(total / b.limit),
    });
  }),
);
app.get(
  "/api/stories/:id",
  requireAuth,
  ar(async (q: StaffRequest, s: any) => {
    const x = await Story.findOne({ publicId: q.params.id })
      .populate("desk", "name")
      .populate("editor layoutArtist", "name");
    if (!x) return s.status(404).json({ error: "Story not found." });
    if (
      q.staff!.role === "layout" &&
      String(x.layoutArtist?._id) !== q.staff!.id
    )
      return s
        .status(403)
        .json({ error: "This story is not assigned to you." });
    if (
      q.staff!.role === "editor" &&
      !q.staff!.desks.includes(String(x.desk?._id || x.desk))
    )
      return s.status(403).json({ error: "Not permitted for this desk." });
    const [comments, attachments, revisions, source] = await Promise.all([
      Comment.find({ story: x._id })
        .populate("author", "name")
        .sort({ createdAt: -1 }),
      Attachment.find({ story: x._id }),
      StoryRevision.find({ story: x._id })
        .populate("editor", "name")
        .sort({ version: -1 }),
      Submission.findOne({ story: x._id })
        .sort({ receivedAt: 1 })
        .select("sender subject body receivedAt scrubberMatches"),
    ]);
    s.json({
      originalAdvisory:x.originalAdvisory,
      ...view({ ...x.toObject(), attachmentCount: attachments.length }),
      sourceSubmission: source
        ? {
            sender: source.sender,
            scrubberMatches: source.scrubberMatches,
            subject: source.subject,
            body: source.body,
            receivedAt: source.receivedAt,
          }
        : undefined,
      comments: comments.map((c: any) => ({
        author: c.author.name,
        text: c.content,
        time: c.createdAt,
      })),
      attachmentFiles: attachments,
      revisions: revisions.map((r: any) => ({
        version: r.version,
        editor: r.editor?.name || "Former staff",
        corrections: q.staff!.role === "layout" ? undefined : r.corrections,
        createdAt: r.createdAt,
        changeNote: r.changeNote,
      })),
    });
  }),
);
app.get(
  "/api/stories/:id/attachments/:attachmentId/open",
  requireAuth,
  ar(async (q: StaffRequest, s: any) => {
    const story = await Story.findOne({ publicId: q.params.id });
    if (!story) return s.status(404).json({ error: "Story not found." });
    const permitted =
      hasFullAccess(q.staff!.role) ||
      (q.staff!.role === "editor" &&
        q.staff!.desks.includes(String(story.desk))) ||
      (q.staff!.role === "layout" &&
        String(story.layoutArtist) === q.staff!.id);
    if (!permitted)
      return s
        .status(403)
        .json({ error: "You do not have access to this story attachment." });
    const attachment = await Attachment.findOne({
      _id: q.params.attachmentId,
      story: story._id,
    }).select("driveId originalName accessStatus");
    if (!attachment?.driveId)
      return s.status(404).json({ error: "The Drive file is unavailable." });
    if (attachment.accessStatus === "blocked")
      return s.status(403).json({ error: "This attachment has been blocked." });
    await ActivityLog.create({
      actor: q.staff!.id,
      action: "attachment.opened",
      targetType: "Attachment",
      target: attachment._id,
      safeMetadata: { story: story.publicId, name: attachment.originalName },
    });
    s.redirect(
      302,
      `https://drive.google.com/file/d/${encodeURIComponent(attachment.driveId)}/view`,
    );
  }),
);
app.get(
  "/api/stories/:id/attachments/:attachmentId/preview",
  requireAuth,
  ar(async (q: StaffRequest, s: any) => {
    const story = await Story.findOne({ publicId: q.params.id });
    if (!story) return s.status(404).json({ error: "Story not found." });
    const permitted =
      hasFullAccess(q.staff!.role) ||
      (q.staff!.role === "editor" &&
        q.staff!.desks.includes(String(story.desk))) ||
      (q.staff!.role === "layout" &&
        String(story.layoutArtist) === q.staff!.id);
    if (!permitted)
      return s
        .status(403)
        .json({ error: "You do not have access to this story attachment." });
    const attachment = await Attachment.findOne({
      _id: q.params.attachmentId,
      story: story._id,
    }).select("driveId originalName mimeType kind accessStatus");
    if (!attachment?.driveId)
      return s.status(404).json({ error: "The Drive file is unavailable." });
    if (attachment.accessStatus === "blocked")
      return s.status(403).json({ error: "This attachment has been blocked." });
    const driveId = encodeURIComponent(attachment.driveId);
    await ActivityLog.create({
      actor: q.staff!.id,
      action: "attachment.previewed",
      targetType: "Attachment",
      target: attachment._id,
      safeMetadata: { story: story.publicId, name: attachment.originalName },
    });
    s.json({
      name: attachment.originalName,
      mimeType: attachment.mimeType,
      kind: attachment.kind,
      previewUrl: `https://drive.google.com/file/d/${driveId}/preview`,
      openUrl: `https://drive.google.com/file/d/${driveId}/view`,
    });
  }),
);
app.patch(
  "/api/stories/:id",
  requireAuth,
  allow("editor", "layout", ...fullAccessRoles),
  ar(async (q: StaffRequest, s: any) => {
    const b = parse(
      z.object({
        kicker: z.string().trim().max(80).optional(),
        headline: z.string().trim().min(4).max(180).optional(),
        deck: z.string().trim().max(500).optional(),
        byline: z.string().trim().max(160).optional(),
        body: z.string().max(150000).optional(),
        summary: z.string().max(500).optional(),
        advisoryAction:z.enum(["Awaiting","Cancelled"]).optional(),
        expectedAt:z.string().datetime().nullable().optional(),
        reservedPage:z.string().trim().max(30).optional(),
        storyType:z.enum(["Advisory","Full Story"]).optional(),
        category: z.string().trim().max(80).optional(),
        labels: z.array(z.string().trim().min(1).max(40)).max(12)
          .refine(tags => new Set(tags.map(tag => tag.toLowerCase())).size === tags.length, "Duplicate tags")
          .optional(),
        dueDate: z.string().datetime().nullable().optional(),
        changeNote: z.string().max(500).optional(),
        corrections: z.array(z.object({
          from: z.string().min(1).max(100), to: z.string().min(1).max(300),
        })).min(1).max(500).optional(),
        dictionaryVersion: z.number().int().nonnegative().optional(),
        editor: z.string().optional(),
        layoutArtist: z.string().optional(),
        sendToLayout: z.boolean().optional(),
        desk: z.string().optional(),
        priority: z.enum(["High", "Normal", "Low"]).optional(),
        expectedVersion: z.number().int().min(1),
      }),
      q.body,
      s,
    );
    if (!b) return;
    const x = await Story.findOne({ publicId: q.params.id });
    if (!x) return s.status(404).json({ error: "Story not found." });
    const layout = q.staff!.role === "layout";
    const tagsOnly = b.labels && Object.keys(q.body).every(key => ["labels", "expectedVersion"].includes(key));
    if (layout && (String(x.layoutArtist) !== q.staff!.id || !tagsOnly))
      return s.status(403).json({ error: "Layout artists can only update tags on their assigned stories." });
    if (q.staff!.role === "editor" && !q.staff!.desks.includes(String(x.desk)))
      return s.status(403).json({ error: "Not permitted for this desk." });
    if (q.staff!.role === "editor" && b.desk && !q.staff!.desks.includes(b.desk))
      return s.status(403).json({ error: "You can only route stories to your permitted desks." });
    if (x.currentVersion !== b.expectedVersion)
      return s
        .status(409)
        .json({
          error:
            "This story changed while you were editing it. Reload before saving.",
          currentVersion: x.currentVersion,
        });
    if(["Layout Submitted","Final Review","Ready for Publication","Published / Archived"].includes(x.stage) && !tagsOnly)
      return s.status(409).json({error:"Editorial copy is locked during approval and after publication."});
    if (b.corrections) {
      const book = await dictionary();
      const scan = scanner(book.rules);
      if (!b.body || book.version !== b.dictionaryVersion || b.corrections.some(
        (item: {from: string; to: string}) => !scan(item.from).some(hit => hit.from === item.from && hit.to === item.to)
      )) return s.status(409).json({ error: "Rules changed or invalid correction. Reload and review again." });
    }
    if (b.editor) {
      const u = await User.findById(b.editor);
      if (!u?.active || (!hasFullAccess(u.role) && (u.role !== "editor" || !u.desks.map(String).includes(b.desk || String(x.desk)))))
        return s
          .status(400)
          .json({
            error: "Choose an active editor or full-access user with access to this desk.",
          });
    }
    if (b.layoutArtist) {
      const u = await User.findById(b.layoutArtist);
      if (!u?.active || (!hasFullAccess(u.role) && (u.role !== "layout" || !u.desks.map(String).includes(b.desk || String(x.desk)))))
        return s
          .status(400)
          .json({
            error:
              "Choose an active layout artist or full-access user with access to this desk.",
          });
    }
    const moved = b.desk && b.desk!==String(x.desk);
    const changes:string[]=[];
    if(moved || (b.category && b.category!==x.category)){
      const target=await EditorialDesk.findById(b.desk||x.desk);
      if(!target)return s.status(400).json({error:"Unknown desk."});
      const name=b.category||x.category;
      if(name!=="General" && !await Category.exists({name,archived:false,desks:target.slug}))
        return s.status(400).json({error:"Choose an active category for this desk."});
      if(moved){
        if(!hasFullAccess(q.staff!.role) && !q.staff!.desks.includes(String(target._id)))return s.status(403).end();
        if(!b.editor)x.editor=undefined;
        if(!b.layoutArtist)x.layoutArtist=undefined;
        changes.push("Routed to "+target.name);
      }
      if(name!==x.category)changes.push("Category: "+name);
    }
    if(b.storyType && b.storyType!==x.storyType)changes.push("Type: "+b.storyType);
    const advisory=x.storyType==="Advisory";
    const becomingAdvisory=!advisory && b.storyType==="Advisory";
    if(x.advisoryState==="Cancelled" || (advisory && b.storyType==="Full Story") ||
       (becomingAdvisory && (x.fullReceivedAt || !["Received","Pending Desk Assignment","Desk Review","Under Editing"].includes(x.stage))))
      return s.status(409).json({error:"This story cannot change type here. An advisory requires a full story reply."});
    if(b.advisoryAction && !advisory && !becomingAdvisory)return s.status(409).json({error:"Only advisories can be reviewed here."});
    if(advisory||becomingAdvisory){
      if(b.sendToLayout||b.layoutArtist||layout)return s.status(409).json({error:"Wait for the full story before layout."});
      x.$where={currentVersion:b.expectedVersion};
      x.layoutArtist=undefined;
      x.advisoryState=b.advisoryAction||x.advisoryState||"Received";
      if(b.expectedAt!==undefined)x.expectedAt=b.expectedAt?new Date(b.expectedAt):undefined;
      if(b.reservedPage!==undefined)x.reservedPage=b.reservedPage;
      if(b.advisoryAction)changes.push(b.advisoryAction==="Cancelled"?"Advisory cancelled":"Reviewed · awaiting full story");
      if(b.advisoryAction==="Cancelled")x.stage="Withdrawn";
    }
    const previousStage = x.stage;
    const previousLayoutArtist = String(x.layoutArtist || "");
    const handoffStages = ["Received", "Pending Desk Assignment", "Desk Review", "Under Editing", "Resubmitted / Under Review", "Editorially Approved"];
    const sendToLayout = b.sendToLayout === true;
    if (sendToLayout && (!b.layoutArtist || !handoffStages.includes(x.stage)))
      return s.status(409).json({ error: "This story cannot be sent to layout from its current stage. Review its status first." });
    if(["Assigned to Layout","Layout In Progress"].includes(x.stage) &&
        ["headline","body","byline","deck","kicker"].some(key=>b[key]!==undefined && b[key]!==x.get(key)))
      x.layoutCycle=randomUUID();
    if (tagsOnly) x.labels = b.labels;
    else Object.assign(x, {
      // The first editor who makes a real change takes responsibility for the story.
      editor: b.editor ?? x.editor ?? q.staff!.id,
      layoutArtist: b.layoutArtist ?? x.layoutArtist,
      desk: b.desk ?? x.desk,
      priority: b.priority ?? x.priority,
      kicker: b.kicker ?? x.kicker,
      headline: b.headline ?? x.headline,
      deck: b.deck ?? x.deck,
      byline: b.byline ?? x.byline,
      body: b.body ?? x.body,
      summary: b.summary ?? x.summary,
      storyType:b.storyType ?? x.storyType,
      category: b.category ?? x.category,
      labels: b.labels ?? x.labels,
      dueDate:
        b.dueDate === undefined
          ? x.dueDate
          : b.dueDate
            ? new Date(b.dueDate)
            : undefined,
    });
    if (sendToLayout) { x.stage = "Assigned to Layout"; x.layoutCycle=randomUUID(); }
    if (
      b.kicker !== undefined ||
      b.headline ||
      b.deck !== undefined ||
      b.byline !== undefined ||
      b.body ||
      b.summary ||
      b.storyType || b.category ||
      b.labels ||
      b.dueDate !== undefined
    ) {
      x.currentVersion++;
      const revision = await StoryRevision.create({
        story: x._id,
        version: x.currentVersion,
        kicker: x.kicker,
        body: x.body,
        headline: x.headline,
        deck: x.deck,
        byline: x.byline,
        editor: q.staff!.id,
        corrections: b.corrections,
        changeNote: tagsOnly ? "Story tags updated" : b.changeNote || "Editorial update",
      });
      s.locals.revision = {version: revision.version, editor: q.staff!.name,
        createdAt: revision.createdAt, changeNote: revision.changeNote, corrections: revision.corrections};
    }
    await x.save();
    if(changes.length) await record(x,changes.join(" · "),q.staff!.id);
    if(moved)await notifyDesk(x,changes[0]);
    if (sendToLayout) {
      await WorkflowEvent.create({ story: x._id, previousStage, nextStage: "Assigned to Layout", actor: q.staff!.id, reason: "Editor approved and sent the story to layout", version: x.currentVersion });
      await Notification.create({ recipient: b.layoutArtist, type: "layout.assigned", message: `${x.publicId} was assigned to you for layout.`, story: x._id });
    } else if (b.layoutArtist && b.layoutArtist !== previousLayoutArtist && ["Assigned to Layout", "Layout In Progress"].includes(x.stage)) {
      await Notification.create({ recipient: b.layoutArtist, type: "layout.assigned", message: `${x.publicId} was assigned to you for layout.`, story: x._id });
    }
    await ActivityLog.create({
      actor: q.staff!.id,
      action: "story.updated",
      targetType: "Story",
      target: x._id,
      safeMetadata: { fields: Object.keys(b) },
    });
    s.json({...view(await x.populate("desk editor layoutArtist", "name")), revision: s.locals.revision});
  }),
);
app.post(
  "/api/stories/:id/transition",
  requireAuth,
  ar(async (q: StaffRequest, s: any) => {
    const b = parse(
      z.object({
        stage: z.enum(stages),
        reason: z.string().max(500).optional(),
      }),
      q.body,
      s,
    );
    if (!b) return;
    const x = await Story.findOne({ publicId: q.params.id });
    if (!x) return s.status(404).json({ error: "Story not found." });
    if (q.staff!.role === "editor" && !q.staff!.desks.includes(String(x.desk)))
      return s.status(403).json({ error: "Not permitted for this desk." });
    if(x.storyType==="Advisory")return s.status(409).json({error:"Review or cancel this advisory in the Advisory Desk."});
    if (!canTransition(q.staff!.role, x.stage as Stage, b.stage))
      return s
        .status(403)
        .json({ error: "That role cannot make this transition." });
    if(["Layout Submitted","Final Review","Ready for Publication"].includes(b.stage))
      return s.status(409).json({error:"Use the layout upload and approval actions."});
    if(b.stage==="Published / Archived" && !await approvedLatest(x,"final"))
      return s.status(409).json({error:"Publication requires an approved proof and latest approved final file."});
    if(b.stage==="Assigned to Layout")x.layoutCycle=randomUUID();
    const prev = x.stage;
    x.stage = b.stage;
    if ((q.staff!.role === "editor" || hasFullAccess(q.staff!.role)) && !x.editor && !["Assigned to Layout", "Layout In Progress"].includes(prev)) x.editor = q.staff!.id as any;
    if (b.stage === "Rejected")
      x.rejectedReason = b.reason || "No reason given";
    await x.save();
    await WorkflowEvent.create({
      story: x._id,
      previousStage: prev,
      nextStage: b.stage,
      actor: q.staff!.id,
      reason: b.reason,
      version: x.currentVersion,
    });
    await Notification.create({
      recipient: q.staff!.id,
      type: "workflow.transition",
      message: `${x.publicId} moved to ${b.stage}`,
      story: x._id,
    });
    s.json(view(await x.populate("desk", "name")));
  }),
);
app.post(
  "/api/stories/:id/comments",
  requireAuth,
  ar(async (q: StaffRequest, s: any) => {
    const b = parse(
      z.object({
        content: z.string().trim().min(1).max(4000),
        parent: z.string().optional(),
      }),
      q.body,
      s,
    );
    if (!b) return;
    const x = await Story.findOne({ publicId: q.params.id });
    if (!x) return s.status(404).json({ error: "Story not found." });
    if (q.staff!.role === "layout" && String(x.layoutArtist) !== q.staff!.id)
      return s
        .status(403)
        .json({ error: "This story is not assigned to you." });
    const comment = await Comment.create({
      story: x._id,
      author: q.staff!.id,
      content: b.content,
      parent: b.parent,
    });
    const names = [
      ...new Set(
        [...b.content.matchAll(/@([\p{L}][\p{L}\s.'-]{1,80})/gu)].map((match) =>
          match[1].trim(),
        ),
      ),
    ];
    if (names.length) {
      const people = await User.find({
        name: { $in: names },
        active: true,
        _id: { $ne: q.staff!.id },
      });
      await Notification.insertMany(
        people.map((person) => ({
          recipient: person._id,
          type: "comment.mention",
          message: `You were mentioned on ${x.publicId}`,
          story: x._id,
        })),
      );
    }
    s.status(201).json(comment);
  }),
);
app.get(
  "/api/notifications",
  requireAuth,
  ar(async (q: StaffRequest, s: any) => {
    const recipient = q.staff!.id;
    const recent = await Notification.find({recipient}).sort({createdAt:-1}).limit(30);
    if (q.query.includeUnread === "true" && recent.length === 30) {
      const older = await Notification.find({
        recipient, readAt:null, _id:{$nin:recent.map(item=>item._id)},
      }).sort({createdAt:-1});
      recent.push(...older);
    }
    s.json(await Notification.populate(recent,{path:"story",select:"publicId headline storyType stage fullReceivedAt"}));
  }),
);
app.patch(
  "/api/notifications/read-all",
  requireAuth,
  ar(async (q: StaffRequest, s: any) => {
    await Notification.updateMany(
      { recipient: q.staff!.id, readAt: { $exists: false } },
      { $set: { readAt: new Date() } },
    );
    s.status(204).end();
  }),
);
app.patch(
  "/api/notifications/:id/read",
  requireAuth,
  ar(async (q: StaffRequest, s: any) => {
    await Notification.updateOne(
      { _id: q.params.id, recipient: q.staff!.id },
      { $set: { readAt: new Date() } },
    );
    s.status(204).end();
  }),
);
app.get(
  "/api/stories/:id/timeline",
  requireAuth,
  ar(async (q: StaffRequest, s: any) => {
    const story = await Story.findOne({ publicId: q.params.id });
    if (!story) return s.status(404).json({ error: "Story not found." });
    if((q.staff!.role==="editor"&&!q.staff!.desks.includes(String(story.desk)))||(q.staff!.role==="layout"&&String(story.layoutArtist)!==q.staff!.id))return s.status(403).end();
    const events = await WorkflowEvent.find({ story: story._id })
      .populate("actor", "name")
      .sort({ createdAt: -1 });
    s.json(
      events.map((event: any) => ({
        id: String(event._id),
        from: event.previousStage,
        to: event.nextStage,
        reason: event.reason,
        actor: event.actor?.name || "System",
        at: event.createdAt,
        version: event.version,
      })),
    );
  }),
);
app.get(
  "/api/layout/queue",
  requireAuth,
  allow("layout", "editor", ...fullAccessRoles),
  ar(async (q: StaffRequest, s: any) => {
    const b = parse(
      z.object({
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(50).default(15),
      }),
      q.query,
      s,
    );
    if (!b) return;
    const filter: any = {
      storyType:{$ne:"Advisory"},
      stage: {
        $in: [
          "Editorially Approved",
          "Assigned to Layout",
          "Layout In Progress",
          "Layout Submitted",
          "Final Review",
          "Ready for Publication",
        ],
      },
    };
    if (q.staff!.role === "layout") filter.layoutArtist = new mongoose.Types.ObjectId(q.staff!.id);
    const [rows, total] = await Promise.all([
      Story.aggregate([
        { $match: filter },
        { $addFields: { priorityRank: { $switch: { branches: [{ case: { $eq: ["$priority", "High"] }, then: 0 }, { case: { $eq: ["$priority", "Normal"] }, then: 1 }], default: 2 } }, deadlineMissing: { $cond: [{ $eq: [{ $ifNull: ["$dueDate", null] }, null] }, 1, 0] } } },
        { $sort: { priorityRank: 1, deadlineMissing: 1, dueDate: 1, updatedAt: -1, _id: 1 } },
        { $skip: (b.page - 1) * b.limit },
        { $limit: b.limit },
      ]).then((items) => Story.populate(items, { path: "desk editor layoutArtist", select: "name" })),
      Story.countDocuments(filter),
    ]);
    s.json({
      items: await Promise.all(
        rows.map(async (story) =>
          view({
            ...story,
            attachmentCount: await Attachment.countDocuments({
              story: story._id,
            }),
          }),
        ),
      ),
      total,
      page: b.page,
      pages: Math.ceil(total / b.limit),
    });
  }),
);
app.post(
  "/api/stories/:id/feedback",
  requireAuth,
  allow("editor", ...fullAccessRoles),
  ar(async (q: StaffRequest, s: any) => {
    const b = parse(
      z.object({
        type: z.enum([
          "revision_request",
          "approval_notice",
          "rejection_notice",
        ]),
        message: z.string().trim().min(5).max(6000),
      }),
      q.body,
      s,
    );
    if (!b) return;
    const story = await Story.findOne({ publicId: q.params.id });
    if (!story) return s.status(404).json({ error: "Story not found." });
    if (q.staff!.role === "editor" && !q.staff!.desks.includes(String(story.desk)))
      return s.status(403).json({ error: "Not permitted for this desk." });
    const key = `${story._id}:${b.type}:${story.currentVersion}`;
    const subject = `[${story.publicId}] ${b.type === "revision_request" ? "Revision requested" : b.type === "approval_notice" ? "Story update" : "Submission update"}`;
    const row = await EmailOutbox.findOneAndUpdate(
      { idempotencyKey: key },
      {
        $setOnInsert: {
          recipient: story.reporter.email,
          story: story._id,
          type: b.type,
          subject,
          body: `Story reference: ${story.publicId}\n\n${b.message}`,
          idempotencyKey: key,
          status: "queued",
        },
      },
      { upsert: true, new: true },
    );
    if (story.storyType!=="Advisory" && b.type === "revision_request" && story.stage !== "Revision Requested") {
      const previous = story.stage;
      story.stage = "Revision Requested";
      await story.save();
      await WorkflowEvent.create({
        story: story._id,
        previousStage: previous,
        nextStage: "Revision Requested",
        actor: q.staff!.id,
        reason: "Reporter feedback queued",
        version: story.currentVersion,
      });
    }
    await ActivityLog.create({
      actor: q.staff!.id,
      action: "email.feedback_queued",
      targetType: "Story",
      target: story._id,
      safeMetadata: { type: b.type, outboxId: String(row._id) },
    });
    s.status(201).json({
      id: String(row._id),
      status: row.status,
      storyReference: story.publicId,
    });
  }),
);
async function approvedLatest(story:any,kind:"proof"|"final"){
  const latest=await LayoutOutput.findOne({story:story._id}).sort({version:-1});
  const proof=await LayoutOutput.findOne({story:story._id,kind:"proof"}).sort({version:-1});
  const approved=(o:any)=>o && o.layoutCycle===story.layoutCycle && o.status==="approved" && o.approvedBy && o.approvedAt;
  return approved(proof) && (kind==="proof" || (approved(latest)&&latest.kind==="final"&&latest.version>proof.version));
}
app.post(
  "/api/stories/:id/layout-uploads",
  requireAuth,
  allow("layout", ...fullAccessRoles),
  ar(async (q: StaffRequest, s: any) => {
    const b = parse(
      z.object({
        name: z.string().trim().min(1).max(255),
        mimeType: z.string().trim().min(3).max(150),
        base64: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/).max(11_200_000),
        kind: z.enum(["proof", "final"]),
        note: z.string().max(1000).optional(),
      }),
      q.body,
      s,
    );
    if (!b) return;
    const bytes = Buffer.from(b.base64, "base64");
    if (!bytes.length || bytes.length > 8 * 1024 * 1024)
      return s.status(400).json({ error: "Layout files must be 8 MB or smaller." });
    if (!isSupportedLayoutMime(b.mimeType))
      return s.status(400).json({ error: "Only PDF, DOCX, ZIP, and image layout files are supported." });
    const story = await Story.findOne({ publicId: q.params.id });
    if (!story) return s.status(404).json({ error: "Story not found." });
    if (q.staff!.role === "layout" && String(story.layoutArtist) !== q.staff!.id)
      return s.status(403).json({ error: "This story is not assigned to you." });
    if (story.storyType==="Advisory" || !["Assigned to Layout", "Layout In Progress"].includes(story.stage))
      return s.status(409).json({ error: "The story is not ready for a layout submission." });

    if(b.kind==="final"&&!await approvedLatest(story,"proof"))return s.status(409).json({error:"Approve a proof before submitting the final file."});
    const uploaded = await sendLayoutFileToDrive({
      storyId: story.publicId,
      name: b.name,
      mimeType: b.mimeType,
      base64: b.base64,
    });
    const last = await LayoutOutput.findOne({ story: story._id }).sort({ version: -1 });
    const output = await LayoutOutput.create({
      layoutCycle:story.layoutCycle,
      story: story._id,
      creator: q.staff!.id,
      driveId: uploaded.driveId,
      name: uploaded.name || b.name,
      mimeType: uploaded.mimeType || b.mimeType,
      kind: b.kind,
      note: b.note,
      version: (last?.version || 0) + 1,
      status: "submitted",
    });
    const previous = story.stage;
    const nextStage = b.kind === "final" ? "Final Review" : "Layout Submitted";
    story.stage = nextStage;
    await story.save();
    await WorkflowEvent.create({
      story: story._id,
      previousStage: previous,
      nextStage,
      actor: q.staff!.id,
      reason: b.kind === "final" ? "Final layout file submitted for publication review" : "Layout proof uploaded to controlled Drive",
      version: story.currentVersion,
    });
    if (story.editor && String(story.editor) !== q.staff!.id)
      await Notification.create({
        recipient: story.editor,
        type: "layout.submitted",
        message: `A ${b.kind} was uploaded for ${story.publicId}.`,
        story: story._id,
      });
    await ActivityLog.create({
      actor: q.staff!.id,
      action: "layout.uploaded",
      targetType: "Story",
      target: story._id,
      safeMetadata: { outputId: String(output._id), kind: b.kind, bytes: uploaded.bytes },
    });
    s.status(201).json(output);
  }),
);
app.post(
  "/api/stories/:id/layout-outputs",
  requireAuth,
  allow("layout", ...fullAccessRoles),
  ar(async (q: StaffRequest, s: any) => {
    const b = parse(
      z.object({
        driveId: z.string().trim().min(3).max(255),
        name: z.string().trim().min(1).max(255),
        mimeType: z.string().trim().min(3).max(150),
        kind: z.enum(["proof", "final"]),
        note: z.string().max(1000).optional(),
      }),
      q.body,
      s,
    );
    if (!b) return;
    const story = await Story.findOne({ publicId: q.params.id });
    if (!story) return s.status(404).json({ error: "Story not found." });
    if (q.staff!.role === "layout" && String(story.layoutArtist) !== q.staff!.id)
      return s
        .status(403)
        .json({ error: "This story is not assigned to you." });
    if (story.storyType==="Advisory" || !["Assigned to Layout", "Layout In Progress"].includes(story.stage))
      return s
        .status(409)
        .json({ error: "The story is not ready for a layout submission." });
    if(b.kind==="final"&&!await approvedLatest(story,"proof"))return s.status(409).json({error:"Approve a proof before submitting the final file."});
    const last = await LayoutOutput.findOne({ story: story._id }).sort({
      version: -1,
    });
    const output = await LayoutOutput.create({
      layoutCycle:story.layoutCycle,
      story: story._id,
      creator: q.staff!.id,
      ...b,
      version: (last?.version || 0) + 1,
      status: "submitted",
    });
    const previous = story.stage;
    const nextStage = b.kind === "final" ? "Final Review" : "Layout Submitted";
    story.stage = nextStage;
    await story.save();
    await WorkflowEvent.create({
      story: story._id,
      previousStage: previous,
      nextStage,
      actor: q.staff!.id,
      reason: b.kind === "final" ? "Final layout file submitted for publication review" : "Layout proof submitted",
      version: story.currentVersion,
    });
    s.status(201).json(output);
  }),
);
app.get(
  "/api/stories/:id/layout-outputs",
  requireAuth,
  ar(async (q: StaffRequest, s: any) => {
    const story = await Story.findOne({ publicId: q.params.id });
    if (!story) return s.status(404).json({ error: "Story not found." });
    if (
      q.staff!.role === "layout" &&
      String(story.layoutArtist) !== q.staff!.id
    )
      return s
        .status(403)
        .json({ error: "This story is not assigned to you." });
    s.json(
      await LayoutOutput.find({ story: story._id })
        .populate("creator approvedBy", "name")
        .sort({ version: -1 }),
    );
  }),
);
app.post(
  "/api/layout-outputs/:id/decision",
  requireAuth,
  allow("editor", ...fullAccessRoles),
  ar(async (q: StaffRequest, s: any) => {
    const b = parse(
      z.object({
        approved: z.boolean(),
        note: z.string().max(1000).optional(),
      }),
      q.body,
      s,
    );
    if (!b) return;
    const output = await LayoutOutput.findById(q.params.id).populate("story");
    if (!output)
      return s.status(404).json({ error: "Layout output not found." });
    const story: any = output.story;
    if (
      q.staff!.role === "editor" &&
      !q.staff!.desks.includes(String(story.desk))
    )
      return s.status(403).json({ error: "Not permitted for this desk." });
    if (story.storyType==="Advisory" || !["Layout Submitted", "Final Review"].includes(story.stage) || output.status !== "submitted")
      return s.status(409).json({ error: "This layout is no longer awaiting review." });
    const latest = await LayoutOutput.findOne({ story: story._id }).sort({ version: -1 });
    if (String(latest?._id) !== String(output._id)) return s.status(409).json({ error: "Only the latest layout version can be reviewed." });
    if (!b.approved && !b.note?.trim()) return s.status(400).json({ error: "Please describe the layout changes needed." });
    if(b.approved && (output.layoutCycle!==story.layoutCycle || (output.kind==="final"&&!await approvedLatest(story,"proof"))))
      return s.status(409).json({error:"Request a new proof for this layout."});
    output.status = b.approved ? "approved" : "revision_requested";
    output.note = b.note || output.note;
    if (b.approved) {
      output.approvedBy = q.staff!.id;
      output.approvedAt = new Date();
      const previous = story.stage;
      story.stage = output.kind === "final" ? "Ready for Publication" : "Layout In Progress";
      await story.save();
      await WorkflowEvent.create({
        story: story._id,
        previousStage: previous,
        nextStage: story.stage,
        actor: q.staff!.id,
        reason: output.kind === "final" ? "Final layout approved for publication" : "Proof approved; final file requested",
        version: story.currentVersion,
      });
    } else {
      const previous = story.stage;
      story.stage = "Layout In Progress";
      await story.save();
      await WorkflowEvent.create({ story: story._id, previousStage: previous, nextStage: story.stage, actor: q.staff!.id, reason: `Layout changes requested: ${b.note.trim()}`, version: story.currentVersion });
    }
    await output.save();
    if (story.layoutArtist) await Notification.create({ recipient: story.layoutArtist, type: "layout.reviewed", message: b.approved ? `${story.publicId}: ${output.kind === "final" ? "Final layout approved." : "Proof approved; please upload the final file."}` : `${story.publicId}: Layout changes requested: ${b.note.trim()}`, story: story._id });
    s.json(output);
  }),
);
app.get(
  "/api/dashboard",
  requireAuth,
  ar(async (q: StaffRequest, s: any) => {
    const now = new Date();
    const base =
      q.staff!.role === "layout"
        ? { layoutArtist: q.staff!.id }
        : q.staff!.role === "editor"
          ? { desk: { $in: q.staff!.desks } }
          : {};
    const [total, approved, pending, layouts, overdue, byDesk, latestStories] =
      await Promise.all([
        Story.countDocuments(base),
        Story.countDocuments({ ...base, stage: "Editorially Approved" }),
        Story.countDocuments({
          ...base,
          stage: {
            $in: [
              "Received",
              "Pending Desk Assignment",
              "Desk Review",
              "Under Editing",
              "Revision Requested",
            ],
          },
        }),
        Story.countDocuments({
          ...base,
          stage: {
            $in: ["Layout In Progress", "Layout Submitted", "Final Review"],
          },
        }),
        Story.countDocuments({
          ...base,
          dueDate: { $lt: now },
          stage: { $nin: ["Published / Archived", "Rejected", "Withdrawn"] },
        }),
        Story.aggregate([
          { $match: base },
          {
            $group: {
              _id: "$desk",
              total: { $sum: 1 },
              editing: {
                $sum: { $cond: [{ $eq: ["$stage", "Under Editing"] }, 1, 0] },
              },
            },
          },
        ]),
        Story.find(base)
          .populate("desk editor layoutArtist", "name")
          .sort({ updatedAt: -1 })
          .limit(8),
      ]);
    const desks = await EditorialDesk.find({
      _id: { $in: byDesk.map((x) => x._id) },
    }).select("name");
    s.json({
      total,
      approved,
      pending,
      layouts,
      overdue,
      byDesk: byDesk.map((x) => ({
        desk:
          desks.find((d) => String(d._id) === String(x._id))?.name ||
          "Unassigned",
        total: x.total,
        editing: x.editing,
      })),
      latestWork: await Promise.all(
        latestStories.map(async (story) =>
          view({
            ...story.toObject(),
            attachmentCount: await Attachment.countDocuments({
              story: story._id,
            }),
          }),
        ),
      ),
    });
  }),
);
app.get(
  "/api/activity",
  requireAuth,
  allow(...fullAccessRoles),
  ar(async (q: any, s: any) => {
    const b = parse(
      z.object({
        q: z.string().max(100).optional(),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(30),
      }),
      q.query,
      s,
    );
    if (!b) return;
    const filter: any = b.q ? { action: { $regex: b.q, $options: "i" } } : {};
    const [items, total] = await Promise.all([
      ActivityLog.find(filter)
        .populate("actor", "name email")
        .sort({ createdAt: -1 })
        .skip((b.page - 1) * b.limit)
        .limit(b.limit),
      ActivityLog.countDocuments(filter),
    ]);
    s.json({
      items,
      total,
      page: b.page,
      pages: Math.ceil(total / b.limit),
    });
  }),
);
app.get(
  "/api/reports/activity.csv",
  requireAuth,
  allow(...fullAccessRoles),
  ar(async (_q: any, s: any) => {
    const rows = await ActivityLog.find()
      .populate("actor", "name email")
      .sort({ createdAt: -1 })
      .limit(1000);
    const esc = (v: any) => `"${String(v ?? "").replaceAll('"', '""')}"`;
    const csv = [
      "Timestamp,Actor,Action,Target type,Target id",
      ...rows.map((row: any) =>
        [
          row.createdAt,
          row.actor?.email || "",
          row.action,
          row.targetType,
          row.target,
        ]
          .map(esc)
          .join(","),
      ),
    ].join("\n");
    s.type("text/csv").attachment("mbi-activity-report.csv").send(csv);
  }),
);
app.get(
  "/api/reporters",
  requireAuth,
  allow(...fullAccessRoles),
  ar(async (_q: any, s: any) =>
    s.json(
      await ReporterProfile.find()
        .populate("desk", "name slug")
        .sort({ name: 1 }),
    ),
  ),
);
app.post(
  "/api/reporters",
  requireAuth,
  allow(...fullAccessRoles),
  ar(async (q: StaffRequest, s: any) => {
    const b = parse(
      z.object({
        name: z.string().trim().min(2).max(120),
        email: z.string().email(),
        desk: z.string().optional(),
        active: z.boolean().default(true),
      }),
      q.body,
      s,
    );
    if (!b) return;
    const reporter = await ReporterProfile.create({
      ...b,
      email: b.email.toLowerCase(),
    });
    await ActivityLog.create({
      actor: q.staff!.id,
      action: "reporter.created",
      targetType: "ReporterProfile",
      target: reporter._id,
    });
    s.status(201).json(reporter);
  }),
);
app.patch(
  "/api/reporters/:id",
  requireAuth,
  allow(...fullAccessRoles),
  ar(async (q: StaffRequest, s: any) => {
    const b = parse(
      z.object({
        name: z.string().trim().min(2).max(120).optional(),
        desk: z.string().nullable().optional(),
        active: z.boolean().optional(),
      }),
      q.body,
      s,
    );
    if (!b) return;
    const reporter = await ReporterProfile.findByIdAndUpdate(
      q.params.id,
      { $set: b },
      { new: true },
    );
    if (!reporter) return s.status(404).json({ error: "Reporter not found." });
    await ActivityLog.create({
      actor: q.staff!.id,
      action: "reporter.updated",
      targetType: "ReporterProfile",
      target: reporter._id,
    });
    s.json(reporter);
  }),
);
app.post(
  "/api/ingestion/jobs/:id/retry",
  requireAuth,
  allow(...fullAccessRoles),
  ar(async (q: StaffRequest, s: any) => {
    const job = await IngestionJob.findByIdAndUpdate(
      q.params.id,
      {
        $set: {
          status: "triage",
          safeError:
            "Retry requested by MIS; resend the source message or run Apps Script after quota recovery.",
          lastAttemptAt: new Date(),
        },
        $inc: { attempts: 1 },
      },
      { new: true },
    );
    if (!job) return s.status(404).json({ error: "Ingestion job not found." });
    await ActivityLog.create({
      actor: q.staff!.id,
      action: "ingestion.retry_requested",
      targetType: "IngestionJob",
      target: job._id,
    });
    s.json(job);
  }),
);
app.use((e: any, _q: any, s: any, _n: any) => {
  console.error(e.message);
  if (e?.code === 11000)
    return s.status(409).json({ error: "That Google email is already assigned to a staff account." });
  s.status(Number(e.status) || 500).json({
    error: Number(e.status) ? e.message : "Server error.",
  });
});
if (process.env.VITEST !== "true")
  connectDatabase()
    .then(async () => {
      await User.updateMany({ role: "management" }, { $set: { role: "executive" } });
      if (process.env.DEMO_MODE === "true") await seedDemo();
      await provisionBootstrapAdmin();
      await restoreNewsroom();
      app.listen(Number(process.env.PORT || process.env.API_PORT || 4000), () =>
        console.log("MBI API running"),
      );
    })
    .catch((e) => {
      console.error("Database startup failed:", e.message);
      process.exit(1);
    });
