import mongoose from 'mongoose'
export async function connectDatabase(uri = process.env.MONGODB_URI) { if (!uri) throw new Error('MONGODB_URI is required outside local demo mode.'); if (mongoose.connection.readyState === 1) return mongoose.connection; await mongoose.connect(uri); return mongoose.connection }
