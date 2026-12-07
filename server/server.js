import express from "express";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import pg from "pg";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const app = express();
const port = Number(process.env.PORT || 3000);
const appId = process.env.DERIV_APP_ID || "";
const baseUrl = (process.env.APP_BASE_URL || `http://localhost:${port}`).replace(/\/$/, "");
const redirectUri = `${baseUrl}/auth/deriv/callback`;
const sessions = new Map();
const COOKIE = "kt_session";
const USER_COOKIE = "kt_user_session";
const pool = process.env.DATABASE_URL ? new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_URL.includes("render.com") ? { rejectUnauthorized: false } : undefined, max: 5 }) : null;
const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;

app.disable("x-powered-by");
app.use(express.json({ limit: "20kb" }));
app.use((req, res, next) => {
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Referrer-Policy", "no-referrer");
  next();
});

function readCookie(req, name) {
  const raw = req.headers.cookie || "";
  for (const part of raw.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return "";
}
function getSession(req, create = false, res = null) {
  let id = readCookie(req, COOKIE);
  let session = id && sessions.get(id);
  if (session && session.expiresAt < Date.now()) {
    sessions.delete(id);
    session = null;
  }
  if (!session && create && res) {
    id = crypto.randomBytes(32).toString("hex");
    session = { createdAt: Date.now(), expiresAt: Date.now() + SESSION_TTL };
    sessions.set(id, session);
    res.cookie(COOKIE, id, { httpOnly: true, secure: baseUrl.startsWith("https://"), sameSite: "lax", path: "/", maxAge: SESSION_TTL });
  }
  return { id, session };
}
function clearSessionCookie(res) {
  res.clearCookie(COOKIE, { httpOnly: true, secure: baseUrl.startsWith("https://"), sameSite: "lax", path: "/" });
}
function noStore(res) {
  res.set("Cache-Control", "no-store, private");
}

app.get("/api/config", (_req, res) => {
  noStore(res);
  res.json({ appIdConfigured: Boolean(appId), platform: "KINGTRADES", oauthReady: Boolean(appId) });
});

app.get("/api/session", async (req, res) => {
  noStore(res);
  const { session } = getSession(req);
  if (!session?.accessToken) return res.json({ connected: false });
  try {
    const response = await fetch("https://api.derivws.com/trading/v1/options/accounts", {
      headers: { Authorization: `Bearer ${session.accessToken}` }
    });
    if (!response.ok) return res.json({ connected: true, accounts: [], accountLookupAvailable: false });
    const payload = await response.json();
    const rawAccounts = Array.isArray(payload.accounts) ? payload.accounts : Array.isArray(payload.data) ? payload.data : [];
    const accounts = rawAccounts.map(account => ({
      accountId: account.account_id || account.id || null,
      loginId: account.loginid || account.login_id || null,
      currency: account.currency || null,
      accountType: account.account_type || account.accountType || null
    })).filter(account => account.accountId || account.loginId);
    session.accounts = accounts;
    return res.json({ connected: true, accounts, accountLookupAvailable: true });
  } catch {
    return res.json({ connected: true, accounts: [], accountLookupAvailable: false });
  }
});

app.get("/auth/deriv", (req, res) => {
  noStore(res);
  if (!appId) return res.status(503).send("KINGTRADES Deriv OAuth is not configured yet. The site owner must add DERIV_APP_ID in Render after registering the OAuth application.");
  const { session } = getSession(req, true, res);
  const verifier = crypto.randomBytes(64).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const state = crypto.randomBytes(24).toString("hex");
  session.oauth = { verifier, state, createdAt: Date.now() };
  const url = new URL("https://auth.deriv.com/oauth2/auth");
  const authParams = {
    response_type: "code",
    client_id: appId,
    redirect_uri: redirectUri,
    scope: "account_manage application_read trade",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256"
  };
  if (req.query.mode === "signup") authParams.prompt = "registration";
  url.search = new URLSearchParams(authParams).toString();
  res.redirect(url.toString());
});

app.get("/auth/deriv/callback", async (req, res) => {
  noStore(res);
  const { session } = getSession(req);
  const oauth = session?.oauth;
  delete session?.oauth;
  if (req.query.error || !req.query.code || !req.query.state || !oauth ||
      req.query.state !== oauth.state || Date.now() - oauth.createdAt > 10 * 60 * 1000) {
    return res.redirect("/?deriv=error");
  }
  try {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: appId,
      code: String(req.query.code),
      code_verifier: oauth.verifier,
      redirect_uri: redirectUri
    });
    const response = await fetch("https://auth.deriv.com/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body
    });
    const tokenData = await response.json();
    if (!response.ok || !tokenData.access_token) {
      console.error("Deriv OAuth token exchange failed:", response.status);
      return res.redirect("/?deriv=error");
    }
    session.accessToken = tokenData.access_token;
    session.tokenExpiresAt = Date.now() + Number(tokenData.expires_in || 0) * 1000;
    session.accounts = [];
    return res.redirect("/?deriv=connected");
  } catch (error) {
    console.error("Deriv OAuth callback failed:", error.message);
    return res.redirect("/?deriv=error");
  }
});

app.post("/api/account/otp", async (req, res) => {
  noStore(res);
  const { session } = getSession(req);
  if (!session?.accessToken) return res.status(401).json({ error: "Connect your Deriv account first." });
  const accountId = String(req.body?.accountId || "");
  const selectedAccount = (session.accounts || []).find(account => String(account.accountId) === accountId);
  const isDemo = String(selectedAccount?.accountType || "").toLowerCase() === "demo";
  if (!accountId || !selectedAccount || !isDemo) return res.status(403).json({ error: "Only a Deriv demo account authorised in this session can open a KINGTRADES trading connection." });
  try {
    const response = await fetch("https://api.derivws.com/trading/v1/options/accounts/" + encodeURIComponent(accountId) + "/otp", {
      method: "POST",
      headers: { Authorization: "Bearer " + session.accessToken }
    });
    const payload = await response.json();
    if (!response.ok || !payload?.data?.url) {
      console.error("Deriv OTP request failed:", response.status);
      return res.status(response.status || 502).json({ error: "Deriv could not open the selected trading session. Reconnect and try again." });
    }
    return res.json({ url: payload.data.url });
  } catch (error) {
    console.error("Deriv OTP request failed:", error.message);
    return res.status(502).json({ error: "Could not reach Deriv. Please try again." });
  }
});

app.post("/api/disconnect", (req, res) => {
  noStore(res);
  const { id } = getSession(req);
  if (id) sessions.delete(id);
  clearSessionCookie(res);
  res.json({ connected: false });
});


function userCookie(req) {
  const raw=req.headers.cookie||"";
  for(const part of raw.split(";")){const i=part.indexOf("=");if(i>0&&part.slice(0,i).trim()===USER_COOKIE)return decodeURIComponent(part.slice(i+1).trim());}
  return "";
}
function setUserCookie(res,token){res.cookie(USER_COOKIE,token,{httpOnly:true,secure:baseUrl.startsWith("https://"),sameSite:"lax",path:"/",maxAge:7*24*60*60*1000});}
async function currentUser(req){
  if(!pool)return null;
  const token=userCookie(req);if(!token)return null;
  const hash=crypto.createHash("sha256").update(token).digest("hex");
  const result=await pool.query("SELECT u.id,u.name,u.email FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>NOW()",[hash]);
  return result.rows[0]||null;
}
async function initAuthDb(){
  if(!pool)return;
  await pool.query(`CREATE TABLE IF NOT EXISTS users (
    id BIGSERIAL PRIMARY KEY, name VARCHAR(80) NOT NULL,
    email VARCHAR(254) NOT NULL UNIQUE, password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS user_sessions (
    id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE, expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
}
app.get("/api/auth/status",(_req,res)=>{noStore(res);res.json({configured:Boolean(pool)});});
app.post("/api/auth/signup",async(req,res)=>{
  noStore(res);if(!pool)return res.status(503).json({error:"Account registration is not configured yet."});
  const name=String(req.body?.name||"").trim(),email=String(req.body?.email||"").trim().toLowerCase(),password=String(req.body?.password||"");
  if(name.length<2||name.length>80)return res.status(400).json({error:"Enter your name (2–80 characters)."});
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return res.status(400).json({error:"Enter a valid email address."});
  if(password.length<10||password.length>128)return res.status(400).json({error:"Use a password between 10 and 128 characters."});
  try{
    const hash=await bcrypt.hash(password,12);
    const created=await pool.query("INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING id,name,email",[name,email,hash]);
    const token=crypto.randomBytes(32).toString("base64url"),tokenHash=crypto.createHash("sha256").update(token).digest("hex");
    await pool.query("INSERT INTO user_sessions(user_id,token_hash,expires_at) VALUES($1,$2,NOW()+INTERVAL '7 days')",[created.rows[0].id,tokenHash]);
    setUserCookie(res,token);return res.status(201).json({user:created.rows[0]});
  }catch(e){if(e.code==="23505")return res.status(409).json({error:"An account with this email already exists. Please log in."});console.error("Signup failed",e.message);return res.status(500).json({error:"Could not create your account. Try again."});}
});
app.post("/api/auth/login",async(req,res)=>{
  noStore(res);if(!pool)return res.status(503).json({error:"Login is not configured yet."});
  const email=String(req.body?.email||"").trim().toLowerCase(),password=String(req.body?.password||"");
  try{
    const found=await pool.query("SELECT id,name,email,password_hash FROM users WHERE email=$1",[email]);
    if(!found.rows[0]||!(await bcrypt.compare(password,found.rows[0].password_hash)))return res.status(401).json({error:"Email or password is incorrect."});
    const u=found.rows[0],token=crypto.randomBytes(32).toString("base64url"),hash=crypto.createHash("sha256").update(token).digest("hex");
    await pool.query("INSERT INTO user_sessions(user_id,token_hash,expires_at) VALUES($1,$2,NOW()+INTERVAL '7 days')",[u.id,hash]);
    setUserCookie(res,token);return res.json({user:{id:u.id,name:u.name,email:u.email}});
  }catch(e){console.error("Login failed",e.message);return res.status(500).json({error:"Login failed. Try again."});}
});
app.get("/api/auth/me",async(req,res)=>{noStore(res);try{const user=await currentUser(req);return res.json({user:user?{id:user.id,name:user.name,email:user.email}:null});}catch{return res.status(500).json({error:"Could not check login status."});}});
app.post("/api/auth/logout",async(req,res)=>{noStore(res);if(pool){const token=userCookie(req);if(token){const hash=crypto.createHash("sha256").update(token).digest("hex");await pool.query("DELETE FROM user_sessions WHERE token_hash=$1",[hash]).catch(()=>{});}}res.clearCookie(USER_COOKIE,{httpOnly:true,secure:baseUrl.startsWith("https://"),sameSite:"lax",path:"/"});res.json({ok:true});});
app.get("/forgot-password",(req,res)=>res.redirect("/login"));
app.use((req,res,next)=>{
  if(req.path.startsWith("/api/")||req.path.startsWith("/auth/")||["/login","/signup","/forgot-password"].includes(req.path)||req.path.startsWith("/css/")||req.path.startsWith("/js/")||req.path.startsWith("/assets/"))return next();
  const { session } = getSession(req);
  if(!session?.accessToken || (session.tokenExpiresAt && session.tokenExpiresAt <= Date.now())) return res.redirect("/login");
  return next();
});
app.use(express.static(path.join(root, "public"), { extensions: ["html"] }));
app.get("*", (_req, res) => res.sendFile(path.join(root, "public", "index.html")));

app.listen(port, "0.0.0.0", () => {
  console.log(`KINGTRADES listening on port ${port}`);
});
