import express from "express";
import crypto from "node:crypto";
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
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: appId,
    redirect_uri: redirectUri,
    scope: "account_manage application_read trade",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256"
  }).toString();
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
  const owned = (session.accounts || []).some(account => String(account.accountId) === accountId);
  if (!accountId || !owned) return res.status(403).json({ error: "Choose an account returned by your Deriv authorisation." });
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

app.use(express.static(path.join(root, "public"), { extensions: ["html"] }));
app.get("*", (_req, res) => res.sendFile(path.join(root, "public", "index.html")));

app.listen(port, "0.0.0.0", () => {
  console.log(`KINGTRADES listening on port ${port}`);
});
