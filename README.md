# KINGTRADES PRO

An independent third-party Deriv trading workspace. KINGTRADES is not affiliated with Deriv.

## Workspaces currently in the codebase

- Dashboard and public synthetic-index market feed.
- Live Markets and digit-frequency analysis.
- Manual Trader: authenticated Deriv demo quotes and explicitly confirmed demo purchases.
- Bot Builder: demo-only Digit Over/Under execution, editable entry-condition blocks, saved local strategies, trade limits, session loss/take-profit limits, and emergency stop.
- Bot Library: starter strategy presets.
- AI Lab: descriptive market statistics, not a predictive AI signal service.
- Trade History: authenticated Deriv account statement, read-only.
- Copy Trader: interface only; live copy execution is not enabled.
- Academy.

## Local development

1. Use Node.js 20 or newer.
2. Run `npm install`.
3. Configure the environment variables below.
4. Run `npm start`.
5. Open `http://localhost:3000`.

## Required environment

- `DERIV_APP_ID`: the registered Deriv application ID.
- `APP_BASE_URL`: the public HTTPS URL used for the OAuth redirect URI.
- `DATABASE_URL`: optional PostgreSQL connection for the legacy local-user tables; Deriv OAuth is the current sign-in route.

Configure the exact OAuth redirect URI in the Deriv application settings to match the server callback route.

## Safety and known limitations

- Automated bot execution is restricted to Deriv demo accounts. Do not treat it as a guaranteed strategy or a source of profit.
- The Bot Builder currently supports a limited Digit Over/Under workflow, not every Deriv contract type or a general-purpose drag-and-drop programming language.
- The manual terminal requires a separate confirmation for every demo purchase.
- AI Lab reports observed data; it does not predict future prices or digits.
- Copy Trader is not connected to provider discovery or live trade mirroring.
- OAuth sessions are currently held in server memory. A server restart or expired token can require the user to authorize again. A persistent encrypted session store and token-expiry recovery are required before production use.
- The current bot's local saved strategies are stored in the browser on the device that created them.
- Real-money automated execution is intentionally not enabled.

## Checks

Run `npm run check` to syntax-check the server and client-side modules. GitHub Actions runs this check on pushes to `main`.

Never commit Deriv passwords, access tokens, private keys, or real environment files. Use Deriv's OAuth authorization flow; never collect a user's Deriv password in KINGTRADES.
