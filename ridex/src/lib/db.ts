import dns from "node:dns";
import mongoose from "mongoose";

// Prefer IPv4 DNS results on Windows/Node to avoid slow IPv6 SRV timeouts
if (typeof dns.setDefaultResultOrder === "function") {
  dns.setDefaultResultOrder("ipv4first");
}

export async function connectDB(): Promise<typeof mongoose> {
  const MONGODB_URI = process.env.MONGODB_URI;
  if (!MONGODB_URI) {
    throw new Error("Please define the MONGODB_URI environment variable");
  }

  if (!global.mongooseCache) {
    global.mongooseCache = { conn: null, promise: null };
  }

  if (global.mongooseCache.conn && mongoose.connection.readyState === 1) {
    return global.mongooseCache.conn;
  }

  const attemptConnect = () =>
    mongoose
      .connect(MONGODB_URI, {
        bufferCommands: false,
        serverSelectionTimeoutMS: 8000,
        family: 4,
      })
      .then((m) => m);

  if (!global.mongooseCache.promise || mongoose.connection.readyState === 0) {
    global.mongooseCache.promise = attemptConnect();
  }

  try {
    global.mongooseCache.conn = await global.mongooseCache.promise;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    global.mongooseCache.promise = null;
    global.mongooseCache.conn = null;

    // Retry once immediately on transient MongoDB Atlas SRV/DNS lookup hiccups
    if (msg.includes("querySrv") || msg.includes("ECONNREFUSED") || msg.includes("ETIMEDOUT")) {
      global.mongooseCache.promise = attemptConnect();
      try {
        global.mongooseCache.conn = await global.mongooseCache.promise;
        return global.mongooseCache.conn;
      } catch (retryErr) {
        global.mongooseCache.promise = null;
        global.mongooseCache.conn = null;
        throw retryErr;
      }
    }
    throw err;
  }

  return global.mongooseCache.conn;
}

export default connectDB;
