import express from "express";
import session from "express-session";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const app = express();
const port = Number(process.env.PORT || 3000);
const appId = process.env.DERIV_APP_ID || "";
const baseUrl = process.env.APP_BASE_URL || `http://localhost:${port}`;
const sessionSecret = process.env.SESSION_SECRET || "local-development-only-change-this-secret";

app.disable("x-powered-by");
app.use(express.json({ limit: "20kb" }));
app.use(session({
  name: "kingtrades.sid",
  secret: sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: baseUrl.startsWith("https://"), maxAge: 30 * 60 * 1000 }
}));

app.get("/api/config", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ appIdConfigured: Boolean(appId), appId: appId || null, platform: "KINGTRADES" });
});

// OAuth is deliberately not enabled until a Deriv OAuth client ID and exact
// registered callback URL have been configured by the project owner.
app.get("/auth/deriv", async (req, res) => {
  if (!appId) return res.status(503).send("Deriv App ID is not configured yet.");
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const state = crypto.randomBytes(24).toString("hex");
  req.session.pkceVerifier = verifier;
  req.session.oauthState = state;
  const redirectUri = new URL("/auth/deriv/callback", baseUrl).toString();
  const params = new URLSearchParams({
    response_type: "code",
    client_id: appId,
    redirect_uri: redirectUri,
    scope: "trade",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256"
  });
  res.redirect(`https://auth.deriv.com/oauth2/auth?${params.toString()}`);
});

app.get("/auth/deriv/callback", async (req, res) => {
  const { code, state, error } = req.query;
  if (error) return res.status(400).send("Deriv authorization was cancelled or declined. You can return to KINGTRADES.");
  if (!code || !state || state !== req.session.oauthState || !req.session.pkceVerifier) {
    return res.status(400).send("The secure sign-in check failed. Please return to KINGTRADES and try again.");
  }
  // The authorization-code exchange is intentionally left disabled until
  // Deriv app registration details and production session storage are verified.
  req.session.pkceVerifier = null;
  req.session.oauthState = null;
  return res.status(501).send("Your Deriv app is registered, but the secure token-exchange step still needs to be configured. No token was stored.");
});

app.use(express.static(path.join(root, "public"), { extensions: ["html"] }));
app.get("*", (_req, res) => res.sendFile(path.join(root, "public", "index.html")));

app.listen(port, "0.0.0.0", () => {
  console.log(`KINGTRADES listening on port ${port}`);
});
