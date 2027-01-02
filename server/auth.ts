import {randomUUID} from "node:crypto";
import {LoginSession,ActivityLog} from "./models.js";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import { User, roles, type Role } from "./models.js";
export type StaffRequest = Request & {
  staff?: {
    username?: string | null;
    id: string;
    role: Role;
    desks: string[];
    name: string;
    email: string;
  };
};
const secret = () =>
  process.env.SESSION_SECRET ||
  (process.env.DEMO_MODE === "true" ? "local-demo-only-change-me" : "");
export const clearSession = (res: Response) => {
  const production = process.env.NODE_ENV === "production";
  return res.clearCookie("mbi_session", {
    httpOnly: true,
    sameSite: production ? "none" : "lax",
    secure: production,
    path: "/api",
  });
};
export async function issueSession(
  res: Response,
  user: { _id: unknown; role: Role; desks: unknown[]; name: string },
) {
  const id=randomUUID();
  const token = jwt.sign(
    {
      jti:id,
      sub: String(user._id),
      role: user.role,
      desks: user.desks.map(String),
      name: user.name,
    },
    secret(),
    { expiresIn: "8h", issuer: "mbi-cms" },
  );
  const production = process.env.NODE_ENV === "production";
  await LoginSession.create({_id:id,user:String(user._id),expiresAt:new Date(Date.now()+8*3600000)});
  await ActivityLog.create({actor:user._id,action:"auth.login",targetType:"User",target:user._id});
  res.cookie("mbi_session", token, {
    httpOnly: true,
    sameSite: production ? "none" : "lax",
    secure: production,
    maxAge: 28800000,
    path: "/api",
  });
}
export async function requireAuth(
  req: StaffRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    const token = req.cookies?.mbi_session;
    if (!token) return res.status(401).json({ error: "Sign in required." });
    const payload = jwt.verify(token, secret(), {
      issuer: "mbi-cms",
    }) as jwt.JwtPayload;
    if (!payload.jti || !await LoginSession.exists({_id:payload.jti,user:payload.sub,expiresAt:{$gt:new Date()}}))
      return clearSession(res).status(401).json({error:"Session expired. Please sign in again."});
    const user = await User.findById(payload.sub).select(
      "name email role desks active archivedAt username",
    );
    if (!user?.active || user.archivedAt || !roles.includes(user.role)) {
      clearSession(res);
      return res
        .status(401)
        .json({
          error: "Your account is no longer active. You have been signed out.",
        });
    }
    req.staff = {
      username: user.username,
      id: String(user._id),
      role: user.role,
      desks: user.desks.map(String),
      name: user.name,
      email: user.email,
    };
    if (!user.username && !["/api/auth/me", "/api/auth/username"].includes(req.path))
      return res.status(403).json({error: "Choose your username before continuing."});
    next();
  } catch {
    clearSession(res);
    return res
      .status(401)
      .json({
        error: "Your session is invalid or expired. Please sign in again.",
      });
  }
}
export const allow =
  (...roles: Role[]) =>
  (req: StaffRequest, res: Response, next: NextFunction) =>
    !req.staff || !roles.includes(req.staff.role)
      ? res
          .status(403)
          .json({ error: "You do not have permission for this action." })
      : next();
export async function googleSignIn(idToken: string, res: Response) {
  const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
  let ticket;
  try {
    ticket = await client.verifyIdToken({
      idToken,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
  } catch {
    throw Object.assign(
      new Error("Google could not verify this sign-in. Please try again."),
      { status: 401 },
    );
  }
  const p = ticket.getPayload();
  if (!p?.sub || !p.email || !p.email_verified)
    throw Object.assign(new Error("Google identity is not verified."), { status: 401 });
  const user = await User.findOne({
    email: p.email.toLowerCase(),
    active: true, archivedAt: { $exists: false },
  });
  if (!user)
    throw Object.assign(
      new Error("This Google account is not approved for MBI Newsroom. Ask an MIS administrator to add it first."),
      { status: 403 },
    );
  if (!user.googleSub) {
    user.googleSub = p.sub;
    await user.save();
  } else if (user.googleSub !== p.sub)
    throw Object.assign(
      new Error("This Google identity does not match the approved staff account."),
      { status: 403 },
    );
  user.lastLoginAt = new Date();
  await user.save();
  await issueSession(res, user);
  return user;
}

export async function endSession(req:Request,res:Response){
  const token=req.cookies?.mbi_session;
  clearSession(res);
  if(token){
    let payload;
    try {payload=jwt.verify(token,secret(),{issuer:"mbi-cms"}) as jwt.JwtPayload}
    catch {return}
    if(payload.jti && (await LoginSession.deleteOne({_id:payload.jti,user:payload.sub})).deletedCount)
      await ActivityLog.create({actor:payload.sub,action:"auth.logout",targetType:"User",target:payload.sub});
  }
}
