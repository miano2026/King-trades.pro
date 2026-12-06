import express from "express";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const app = express();
const port = Number(process.env.PORT || 3000);
const appId = process.env.DERIV_APP_ID || "";
const baseUrl = process.env.APP_BASE_URL || `http://localhost:${port}`;

app.disable("x-powered-by");
app.use(express.json({ limit: "20kb" }));


app.get("/api/config", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ appIdConfigured: Boolean(appId), appId: appId || null, platform: "KINGTRADES" });
});

// OAuth is deliberately not enabled until a Deriv OAuth client ID and exact
// registered callback URL have been configured by the project owner.
app.get("/auth/deriv", (_req, res) => {
  res.status(503).send("Deriv OAuth is not enabled yet. Complete the registered OAuth client setup and secure server-side session storage before connecting accounts.");
});

app.use(express.static(path.join(root, "public"), { extensions: ["html"] }));
app.get("*", (_req, res) => res.sendFile(path.join(root, "public", "index.html")));

app.listen(port, "0.0.0.0", () => {
  console.log(`KINGTRADES listening on port ${port}`);
});
