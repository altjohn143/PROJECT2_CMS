import 'dotenv/config'
import crypto from 'node:crypto'
import { simulatedSubmission } from '../server/fixtures.js'

const url=process.env.INGESTION_API_URL
const secret=process.env.INGESTION_SHARED_SECRET
if(!url||!secret)throw new Error('Set INGESTION_API_URL and INGESTION_SHARED_SECRET in local .env.')
const raw=JSON.stringify(simulatedSubmission), timestamp=String(Date.now())
const signature=crypto.createHmac('sha256',secret).update(`${timestamp}.${raw}`).digest('hex')
const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-MBI-Timestamp':timestamp,'X-MBI-Signature':signature},body:raw})
const result=await response.text()
if(!response.ok)throw new Error(`Ingestion test failed (${response.status}): ${result}`)
console.log(`Mock ingestion accepted: ${result}`)
