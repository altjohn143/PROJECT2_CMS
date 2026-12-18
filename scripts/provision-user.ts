import 'dotenv/config'
import { connectDatabase } from '../server/db.js'
import { EditorialDesk, User, roles, type Role } from '../server/models.js'

const [email,roleValue,...deskSlugs]=process.argv.slice(2)
if(!email||!roles.includes(roleValue as Role))throw new Error(`Usage: npm run provision:user -- <email> <${roles.join('|')}> [desk-slug...]`)
await connectDatabase()
const desks=deskSlugs.length?await EditorialDesk.find({slug:{$in:deskSlugs}}):[]
if(deskSlugs.length!==desks.length)throw new Error('One or more desk slugs do not exist. Use: business, markets, finance, enterprise.')
const user=await User.findOneAndUpdate({email:email.toLowerCase()},{$set:{role:roleValue,desks:desks.map(d=>d._id),active:true},$setOnInsert:{name:email.split('@')[0]}},{upsert:true,new:true})
console.log(`Approved ${user.email} as ${user.role}.`)
process.exit(0)
