import {afterEach, expect, it, vi} from "vitest";
import {OAuth2Client} from "google-auth-library";
import {LoginSession,ActivityLog,User} from "./models.js";
import {googleSignIn,requireAuth} from "./auth.js";

afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs()});

it("records verified sign-in once and restricts onboarding until a username is set",async()=>{
  vi.spyOn(LoginSession,"create").mockResolvedValue({} as any);
  vi.spyOn(LoginSession,"exists").mockResolvedValue({} as any);
  vi.spyOn(ActivityLog,"create").mockResolvedValue({} as any);
  vi.stubEnv("SESSION_SECRET","test-only-session");
  const user:any={_id:"staff",active:true,name:"Example",email:"staff@example.test",googleSub:"verified",role:"admin",desks:[],save:vi.fn()};
  vi.spyOn(OAuth2Client.prototype,"verifyIdToken").mockImplementation(async()=>({getPayload:()=>({sub:"verified",email:user.email,email_verified:true})}) as any);
  vi.spyOn(User,"findOne").mockResolvedValue(user);
  vi.spyOn(User,"findById").mockReturnValue({select:async()=>user} as any);
  const res:any={cookie:vi.fn(),status:vi.fn().mockReturnThis(),json:vi.fn()};
  await googleSignIn("test",res);
  expect(user.lastLoginAt).toBeInstanceOf(Date);
  const req:any={cookies:{mbi_session:res.cookie.mock.calls[0][1]},path:"/api/people"};
  const next=vi.fn();
  await requireAuth(req,res,next);
  expect(res.status).toHaveBeenCalledWith(403);
  expect(next).not.toHaveBeenCalled();
  for(const path of ["/api/auth/me","/api/auth/username"]) await requireAuth({...req,path},res,next);
  user.username="example";
  await requireAuth(req,res,next);
  expect(next).toHaveBeenCalledTimes(3);
  expect(user.save).toHaveBeenCalledTimes(1);
});
