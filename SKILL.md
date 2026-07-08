---
name: loomta
description: Drive the Loomta API from the shell or an agent to publish and schedule TikTok content — one video or a 1–35 image photo carousel — plus media upload and AI-assisted captions. Commands read flags and emit JSON.
homepage: https://loomta.com
metadata: {"openclaw":{"emoji":"📱","requires":{"bins":[],"env":["LOOMTA_API_KEY"]}}}
---

Loomta is a TikTok-first publishing tool. This skill wraps its API as a small
command set so an agent can connect an account's content pipeline to TikTok
without using the web app. Tooling permission needed: `Bash(loomta:*)`.

## Install

```bash
npm install -g @loomta/cli
# or: pnpm install -g @loomta/cli
```

## Authenticate first

Nothing works without credentials. There are three ways to authenticate, in
order of convenience:

```bash
# 1. Browser login (device flow). Prints a confirmation code, opens the browser
#    to approve, then saves a key to ~/.loomta/credentials.json (mode 600).
#    Best for humans / interactive shells.
loomta auth:login

# 2. Non-interactive / CI / agents: pass an existing key directly. Create one
#    under Workspace settings → API Keys (shown once, looks like loomta_sk_…).
loomta auth:login --api-key loomta_sk_xxx

# 3. …or pass it per shell. The env var wins over the saved file.
export LOOMTA_API_KEY=loomta_sk_xxx
```

The browser flow works headless too: if no browser can open (SSH/container),
it prints a URL + code to enter on any other device. For fully unattended
environments (CI, agents with no browser), prefer option 2 or 3.

Confirm the key resolves before doing anything else:

```bash
loomta auth:status     # prints { status: "authenticated", connectedPlatforms: N }
```

Every plan — Free included — can call the API. What varies by plan is the
*amount*: monthly posts, storage, connected accounts, and AI credits. Hitting a
cap returns HTTP 409/402 with a specific `code` (for example `post_limit_reached`),
so branch on the code rather than the prose.

Talking to a self-hosted or staging backend instead of `api.loomta.com`? Set
`LOOMTA_API_URL` (or pass `--api-url` to `auth:login`) before authenticating.

## The one rule about media

TikTok will not accept a local path or an arbitrary web link — it only ingests
media that Loomta has hosted. So **uploading is a prerequisite, not a
convenience**. Upload returns a ready-to-use object immediately (no second
"finalize" step); take its `id` and hand that to the post:

```bash
ID=$(loomta upload clip.mp4 | jq -r '.id')
loomta posts:create -c "ship day 🚀" -m "$ID" -i "<platform-id>" --mode now
```

If you skip the upload and pass a filename to `-m`, the post will be rejected.

## A normal run, start to finish

```bash
loomta auth:status                                   # 1. key is valid?
PID=$(loomta platforms:list \
  | jq -r '.platforms[] | select(.provider=="tiktok") | .id' | head -n1)  # 2. which account
loomta platforms:schema "$PID"                       # 3. limits + allowed settings
ID=$(loomta upload promo.mp4 | jq -r '.id')          # 4. host the media
loomta posts:create -c "Try the app #fyp" -m "$ID" -i "$PID" --mode now    # 5. publish
loomta posts:list                                    # 6. confirm / review
```

## Command set

Colon and space forms are interchangeable (`posts:create` ≡ `posts create`).
stdout is always JSON; failures print `{ "error": { "code", "message" } }` to
stderr and exit 1.

| Area | Command | Purpose |
|------|---------|---------|
| Auth | `auth:login [--api-key <k>] [--no-browser] [--api-url <u>]` | Browser device-flow login, or store a key with `--api-key` |
| | `auth:status` | Report whether the current key works |
| | `auth:logout` | Forget the stored key |
| Accounts | `platforms:list` | Connected accounts and their IDs |
| | `platforms:schema <id>` | Content/media limits and setting fields |
| Media | `upload <file> [--media-type image\|video] [--folder-id <id>]` | Host a file, returns a ready object with `id` |
| | `media:list [--folder-id <id\|null>] [--media-type image\|video] [--source upload\|composite\|generated\|all]` | Browse hosted media |
| | `media:folders:list` / `media:folders:create <name>` | Folder management |
| Posts | `posts:create -c <text> -i <ids> [-m <ids>] [--mode draft\|now\|schedule] [-s <iso>] [--settings <json>] [--comments <json>]` | Create on one or more accounts |
| | `posts:list [--start-date <iso>] [--end-date <iso>]` | Range query |
| | `posts:get <id>` | One post group |
| | `posts:reschedule <id> -s <iso>` | Move a scheduled time |
| | `posts:publish <id> [--mode now\|schedule] [-s <iso>]` | Publish/schedule a DRAFT |
| | `posts:delete <id>` | Remove a post |
| Captions (AI) | `slides:caption -r <text> [-n <3-10>] [--language <l>] [--slide-length short\|medium\|long] [--image-prompt]` | Draft a caption + per-slide text |
| | `slides:composite --slides <json> [--text-style-id <id>] [--caption-size small\|medium\|large]` | Burn captions onto hosted images (free) |
| | `slides:generate -i <ids> --mode <m> (--topic <t> \| --slides <json>) [--wait] …` | Hands-off: AI captions + AI images + post (async) |
| | `slides:generate:status <jobId>` | Poll a generation job |

`--text-style-id` (font used for baked-in captions): `tiktok-sans`, `anton`,
`montserrat`, `poppins`, `league-spartan`. Omit to use the workspace default.

`-i`/`-m` take comma-separated IDs. `--mode` is `now` by default on `posts:create`,
switching to `schedule` automatically when you pass `-s`; `schedule` requires `-s`.
`slides:caption` and `slides:generate` spend AI credits (`slides:generate` spends
image credits); `slides:composite` is free. `slides:generate` is asynchronous —
it returns a `jobId`; pass `--wait` to block until the job reaches `DONE`/`FAILED`,
or poll `slides:generate:status <jobId>` yourself.

## What TikTok expects

- A post is **either** a single video **or** a carousel of **1–35 images** —
  never a mix.
- Read the live, account-specific setting values from `platforms:schema` rather
  than guessing. Notable keys passed through `--settings '{…}'`:
  - `content_posting_method` — `DIRECT_POST` (goes live) or `UPLOAD` (lands in
    the TikTok inbox to finish by hand).
  - `privacy_level` — must be one the account actually offers (the schema lists
    them).
  - plus `title`, `description`, `duet`, `stitch`, `comment`,
    `brand_content_toggle`, `brand_organic_toggle`, `video_made_with_ai`.
- A public post ID may not exist the instant you publish; TikTok can keep a post
  in a processing state briefly before the link resolves.

## Worked examples

Publish a video immediately, public:

```bash
PID=$(loomta platforms:list | jq -r '.platforms[]|select(.provider=="tiktok").id' | head -n1)
ID=$(loomta upload launch.mp4 | jq -r '.id')
loomta posts:create -c "We just shipped 🚀 #buildinpublic" -m "$ID" -i "$PID" \
  --mode now --settings '{"privacy_level":"PUBLIC_TO_EVERYONE"}'
```

Draft first, review, then publish (useful when a human should approve before it
goes out):

```bash
PID=$(loomta platforms:list | jq -r '.platforms[]|select(.provider=="tiktok").id' | head -n1)
ID=$(loomta upload launch.mp4 | jq -r '.id')
POST=$(loomta posts:create -c "ship day 🚀" -m "$ID" -i "$PID" --mode draft | jq -r '.results[0].post.root.id')
# ...human reviews with `loomta posts:get "$POST"`, then...
loomta posts:publish "$POST" --mode now
# or schedule it instead of publishing immediately:
loomta posts:publish "$POST" --mode schedule -s "2026-07-01T12:00:00Z"
```

Add a reply comment at creation time:

```bash
loomta posts:create -c "ship day 🚀" -m "$ID" -i "$PID" --mode now \
  --comments '[{"content":"link in bio 👆","delayInMinutes":5}]'
```

Queue a three-image carousel for later:

```bash
PID=$(loomta platforms:list | jq -r '.platforms[]|select(.provider=="tiktok").id' | head -n1)
A=$(loomta upload a.jpg | jq -r '.id'); B=$(loomta upload b.jpg | jq -r '.id'); C=$(loomta upload c.jpg | jq -r '.id')
loomta posts:create -c "3 reasons to try us" -m "$A,$B,$C" -i "$PID" -s "2026-07-01T15:00:00Z"
```

Generate copy, then bake it onto images:

```bash
loomta slides:caption -r "Why indie devs love our app" -n 4        # → caption + slide texts
# upload each base image, then composite the chosen captions onto them:
loomta slides:composite --slides '[{"index":0,"mediaId":"<id>","caption":"Reason 1"}]'
# feed the composited media IDs into posts:create
```

Keep uploads organized in a folder:

```bash
FOLDER=$(loomta media:folders:create "July launch" | jq -r '.id')
loomta upload teaser.mp4 --folder-id "$FOLDER"
loomta media:list --folder-id "$FOLDER"
```

Fully hands-off — let Loomta write the captions, generate the images, and build the post:

```bash
PID=$(loomta platforms:list | jq -r '.platforms[]|select(.provider=="tiktok").id' | head -n1)
# --wait blocks until the async job finishes and prints the terminal job (with postGroupId)
loomta slides:generate -i "$PID" --mode draft --topic "3 reasons indie devs love our app" --wait
# or fire-and-poll:
JOB=$(loomta slides:generate -i "$PID" --mode draft --topic "…" | jq -r '.jobId')
loomta slides:generate:status "$JOB"
```

Or supply your own captions + image prompts instead of a topic (`--slides` takes
`{index, caption, imagePrompt}`; `imagePrompt` is required on this path since
there's no topic for Loomta to derive one from):

```bash
loomta slides:generate -i "$PID" --mode draft --wait \
  --slides '[
    {"index":0,"caption":"3 reasons to try us","imagePrompt":"bold app icon on a gradient background"},
    {"index":1,"caption":"Reason 1: it just works","imagePrompt":"minimalist checkmark illustration"}
  ]'
```

`--wait` polls every ~2s and gives up after 5 minutes with a `poll_timeout`
error (the job itself keeps running — check it with `slides:generate:status`).

## When something fails

- `not_authenticated` — no key resolved; run `auth:login` or set `LOOMTA_API_KEY`.
- A filename was passed to `-m` — host it with `upload` first and use the `id`.
- `media_not_ready` — the media ID is wrong or belongs to another workspace.
- `post_limit_reached` (409) — the monthly post cap is hit; the plan needs upgrading.
- `ai_credit_limit_reached` (402) — `slides:caption`'s monthly caption-credit cap is hit.
- `ai_image_limit_reached` (402) — `slides:generate`'s monthly image-credit cap is hit.
- `not_a_draft` (409) — `posts:publish` was called on a post that isn't in `DRAFT` state.
- `scheduled_for_required` — `--mode schedule` needs `-s <iso>` (applies to
  `posts:create`, `posts:publish`, and `slides:generate`).
- `invalid_request` (400) — payload failed validation; the `message`/`details`
  in the error JSON name the offending field.
- `poll_timeout` — `slides:generate --wait` gave up after 5 minutes; the job is
  still running, poll it with `slides:generate:status <jobId>`.
- A `privacy_level` error — pick a value from `platforms:schema`; accounts differ.
- A mixed-media post — split video and images into separate posts.

## Cheat sheet

```bash
loomta auth:status
loomta platforms:list
loomta upload <file>                       # → { id, publicUrl, status:"READY", … }
loomta posts:create -c "text" -m "<id>" -i "<pid>" --mode now
loomta posts:create -c "text" -m "<id>" -i "<pid>" -s "2026-07-01T12:00:00Z"
loomta posts:list ; loomta posts:get <id> ; loomta posts:delete <id>
loomta posts:publish <id> --mode now              # promote a draft
loomta slides:caption -r "topic" -n 5
loomta slides:generate -i "<pid>" --mode draft --topic "topic" --wait
```
