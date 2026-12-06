# KINGTRADES

A Deriv-focused market analysis dashboard starter.

## Features in this release
- Responsive trading dashboard for synthetic indices
- Public Deriv tick streaming (requires a registered Deriv App ID)
- Live quote display and simple line chart
- Market watch for R_10, R_25, R_50, R_75 and R_100
- Descriptive market observations (not trading signals)
- Demo-first account connection placeholder and risk-control interface
- No automated order execution in this release

## Run locally
1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and set `DERIV_APP_ID` after registering your app.
4. Run `npm start`.
5. Open http://localhost:3000.

## Render deployment
- Runtime: Node
- Build command: `npm install`
- Start command: `npm start`
- Add environment variable `DERIV_APP_ID` in the Render dashboard.
- Set `APP_BASE_URL` to your HTTPS Render URL when configuring OAuth later.

## Security
Never commit access tokens, passwords, private keys, or your real `.env` file. The public market feed does not need account credentials. Account authorization and trade execution are intentionally not enabled in this starter.

## Disclaimer
KINGTRADES is an independent third-party project and is not affiliated with or endorsed by Deriv. Market observations are informational only and do not guarantee outcomes. Trading involves risk.
