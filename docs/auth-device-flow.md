# Auth: browser device-flow login

This guide describes the Loomta CLI authentication system and the steps to
publish a new `@loomta/cli` release.

## Authentication methods

Three ways to authenticate, in order of convenience:

```bash
# 1. Browser device flow (default) — best for humans / interactive shells
loomta auth:login

# 2. Non-interactive / CI / agents — pass an existing key
loomta auth:login --api-key loomta_sk_xxx

# 3. Environment variable — wins over the saved file
export LOOMTA_API_KEY=loomta_sk_xxx
```

Other commands: `loomta auth:status`, `loomta auth:logout`.

## How the device flow works

```
loomta auth:login
  → POST {host}/auth/device/start         CLI gets device_code (secret) + user_code
  Confirmation code: LMT-XXXX-XXXX
  Opening browser to: https://loomta.com/cli-auth?code=LMT-XXXX-XXXX
  Waiting for authorization...            CLI polls POST {host}/auth/device/token
        browser: log in → pick workspace → Authorize
                 (server mints a loomta_sk_ key, binds it to the request)
  Authorized! API key saved to ~/.loomta/credentials.json
```

- `user_code` (`LMT-XXXX-XXXX`): shown to the user and pre-filled in the URL.
- `device_code`: secret the CLI keeps and **polls with** — never displayed.
- **Headless / SSH / containers**: if no browser can open, the CLI prints the URL
  and code to enter on another device. Force this with `--no-browser`.
- The minted key appears in the dashboard named `CLI device login · <date>` and is
  revocable there.

### Backend dependency

The device flow requires backend support that must be deployed **before** this CLI
release is usable against production:

- Endpoints: `POST /auth/device/start`, `POST /auth/device/token` (public),
  `POST /auth/device/approve` (session-authed).
- A `cli_auth_requests` table (Drizzle migration `0023_*`). Run
  `npm run db:migrate` in `apps/backend` against production.
- The frontend `/cli-auth` approval page.
- `PUBLIC_API_KEY_SECRET` must be set on the backend (the device routes are only
  mounted when it is).

> If you publish the CLI before the backend is live, `loomta auth:login` (device
> flow) will fail; `--api-key` and `LOOMTA_API_KEY` still work.

## Environment variables

| Variable | Purpose |
|----------|---------|
| `LOOMTA_API_KEY` | API key — bypasses stored credentials |
| `LOOMTA_API_URL` | Override API host (default: `https://api.loomta.com`) |

## Release checklist

1. **Backend is live first.** Deploy backend + frontend with the device-flow
   endpoints, run the production DB migration, and confirm `PUBLIC_API_KEY_SECRET`
   is set.
2. **Bump the version** in `package.json`.
3. **Build:** `npm run build` (outputs `dist/`).
4. **Typecheck:** `npm run typecheck`.
5. **Smoke test the flow** against a real or mock backend:
   ```bash
   node dist/index.js auth login --api-url https://api.loomta.com
   node dist/index.js auth status
   node dist/index.js auth logout
   ```
   Also test `--no-browser` (headless) and `--api-key` (non-interactive).
6. **Publish:** `npm publish` (the `prepublishOnly` script rebuilds). The package
   is published with `publishConfig.access: public`.
7. **Verify install:**
   ```bash
   npm install -g @loomta/cli
   loomta --version
   loomta auth:login
   ```

## Rollback

If the device flow misbehaves in production, users can keep working via
`loomta auth:login --api-key <key>` or `LOOMTA_API_KEY`. The backend device
endpoints can be disabled by unsetting `PUBLIC_API_KEY_SECRET`.
