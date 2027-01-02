import mongoose,{Types,Schema,model} from "mongoose";
import type {Express} from "express";
import {z} from "zod";
import {allow,requireAuth,type StaffRequest} from "./auth.js";
import {EditorialDesk,Story,User,WorkflowEvent,Notification} from "./models.js";
import {categories,desks} from "./legacy.js";
import {fullAccessRoles} from "../src/access.js";

export const Category=mongoose.models.Category||model("Category",new Schema({
  slug:{type:String,unique:true},name:{type:String,required:true},desks:[String],
  description:String,parent:String,archived:Boolean
},{timestamps:true}));
export async function restoreNewsroom(){
  await Promise.all([Category.init(),EditorialDesk.init()]);
  await EditorialDesk.bulkWrite(Object.entries(desks).map(([slug,name])=>({
    updateOne:{filter:{slug},update:{$setOnInsert:{slug,name}},upsert:true,timestamps:false}
  })));
  await Category.bulkWrite(categories.map(c=>({
    updateOne:{filter:{slug:c.slug},update:{$setOnInsert:{...c,archived:false}},upsert:true,timestamps:false}
  })));
}
export async function notifyDesk(story:any,reason:string){
  const people=await User.find({active:true,$or:[...(story.editor?[{_id:story.editor}]:[]),{role:"editor",desks:story.desk},{role:{$in:[...fullAccessRoles]}}]}).select("_id");
  await Notification.insertMany(people.map(p=>({recipient:p._id,story:story._id,type:"story.routed",message:story.publicId+" · "+reason})));
}
export async function record(story:any,reason:string,actor?:string){
  await WorkflowEvent.create({story:story._id,previousStage:story.stage,nextStage:story.stage,version:story.currentVersion,systemEvent:!actor,actor,reason});
}
export function newsroomRoutes(app:Express){
  app.get("/api/categories",requireAuth,async (q:StaffRequest,s)=>{
    const scope=q.staff!.role==="layout"?{layoutArtist:new Types.ObjectId(q.staff!.id)}:q.staff!.role==="editor"?{desk:{$in:q.staff!.desks.map(id=>new Types.ObjectId(id))}}:{};
    const counts=await Story.aggregate([{$match:scope},{$group:{_id:"$category",count:{$sum:1}}}]);
    const map=new Map(counts.map(c=>[c._id,c.count]));
    s.json((await Category.find().sort({name:1}).lean()).map(c=>({...c,count:map.get(c.name)||0})));
  });
  app.put("/api/categories",requireAuth,allow(...fullAccessRoles),async(q,s)=>{
    const data=z.object({slug:z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(100),name:z.string().trim().min(1).max(80),
      parent:z.string().default(""),description:z.string().trim().max(500).default(""),archived:z.boolean(),
      desks:z.array(z.string()).min(1).max(100),create:z.boolean()}).safeParse(q.body);
    if(!data.success){s.status(400).json({error:"Provide a category name, valid slug and at least one desk."});return}
    const {create,...item}=data.data;
    const all=await Category.find();
    const old=all.find(c=>c.slug===item.slug);
    const reject=(error:string)=>s.status(409).json({error});
    if(create===!!old||all.some(c=>c.slug!==item.slug&&c.name.toLowerCase()===item.name.toLowerCase())){
      reject("Category name or slug already used, or category no longer exists.");return}
    if(old&&old.name!==item.name&&await Story.exists({category:old.name})){
      reject("Reassign stories before renaming this category.");return}
    const seen=new Set([item.slug]);
    let parent=item.parent;
    while(parent){
      const row=all.find(c=>c.slug===parent&&!c.archived);
      if(!row||seen.has(parent)){reject("Choose an active parent outside this category’s descendants.");return}
      seen.add(parent);parent=row.parent;
    }
    if(item.archived&&all.some(c=>c.parent===item.slug&&!c.archived)){reject("Move active subcategories first.");return}
    if(await EditorialDesk.countDocuments({slug:{$in:item.desks}})!==item.desks.length){reject("Check the selected desks.");return}
    if(create)await Category.create(item);
    else await Category.updateOne({slug:item.slug},{$set:item});
    s.json(item);
  });
}
