# Drippy Cloud: accounts, cloud projects and video rooms (Supabase)

Drippy Cloud is optional. Without it, Drippy Beats runs in **guest mode**: everything is local to the browser (projects in the
browser's storage, bundles you download yourself) and there is no account button. With it you get:

| Feature | How it works |
|---|---|
| Sign in | Email magic link (no password) or "Continue with Google" (Supabase Auth, PKCE flow) |
| Profile | Display name + colour (`public.profiles`), shown in rooms, on video tiles and on your Freestyle track |
| Cloud projects | "☁ Save current project" zips the project with its samples (`.odb`, the same format as *Export Bundle*) into a private Storage bucket (`projects/<your user id>/<project uuid>.odb`) plus a row in `public.projects`. Only you can list, open or delete your files (row-level security). |
| Rooms | A private Supabase Realtime channel `room:<name>`. Presence shows who's here (and who is recording), the chat syncs over it, and it carries the WebRTC signaling for video/voice. Share `…/drippy-beats/?room=<name>`. |
| Video chat | openDAW's call UI (in the chat tab on the right edge): join with or without video, mic and camera toggles, talking rings. Each tile has **mute** (🔈/🔇, on your side only), **hide video** (🙈/👁) and **pop out** (⧉, Picture-in-Picture, with a fullscreen fallback). Media goes peer to peer; Supabase only passes the offers, answers and ICE candidates. |

Code: `packages/app/studio/src/cloud/` (CloudConfig, DrippyCloud, DrippyRoom, AccountPanel). Schema: `supabase/migrations/`.
Tests: `supabase/tests/cloud.test.mjs` (row-level security and Realtime authorization) and `src/cloud/CloudConfig.test.ts`.

Not over Supabase: **collaborative editing of one project** still uses openDAW's own room server ("New Live Room"), which
only accepts openDAW's sites and local installs. Drippy rooms are for talking, seeing each other and chatting while each
person works (or records takes) on their own computer.

---

## 1. Create the Supabase project (free tier)

1. Sign up at <https://supabase.com> (GitHub or email) and create a project in the free plan. Pick a region near you and
   save the database password somewhere safe (it's not needed by the app).
2. Note the **Project URL** (`https://<ref>.supabase.co`) and the **publishable key** (`sb_publishable_…`) or the legacy
   **anon key** (`eyJ…`). In the dashboard: *Project Settings → API Keys*. Both are public by design: row-level security
   protects the data.
   **Never use the `service_role` / `sb_secret_…` key in the app.** The build script refuses to publish one.

Free-plan notes: 500 MB database, 1 GB file storage, 50k monthly active users, 200 concurrent Realtime connections, and
projects pause after a week without activity (open the dashboard to resume).

## 2. Create the tables, bucket and policies

Paste these files into *SQL Editor → New query → Run*, **in this order**:

1. `supabase/migrations/20261129000000_drippy_cloud.sql` (accounts, cloud projects, rooms). Skip it if it already
   ran; it is not meant to run twice.
2. `supabase/migrations/20261129120000_drippy_collab.sql` (live co-producing). It is safe to run again.

To check what is there, run:

```sql
select to_regclass('public.profiles') as cloud, to_regclass('public.collab_rooms') as collab;
```

Both columns show a table name once both migrations have run; `null` means that one is still missing.

Or with the CLI:

```bash
npx supabase login            # opens the browser
npx supabase link --project-ref <ref>
npx supabase db push          # applies supabase/migrations
```

This creates `profiles` (filled automatically on sign-up from the Google name or the email prefix), `projects`, the
private `projects` bucket (50 MB per file) and the policies on `realtime.messages` that let signed-in users use
`room:*` channels. The collab migration adds `collab_rooms` / `collab_members`, the `create_collab_room` and
`join_collab_room` functions, members-only policies for `collab:<room>` channels, and the private `collab` bucket
(see [co-producing.md](co-producing.md#security-supabase)). The share migration (`20261129200000_drippy_share.sql`)
adds revisions and `project_versions`, `shares`, `share_comments`, the public `shares` bucket for previews and the
`get_share` / `add_share_comment` functions for listeners (see [sharing.md](sharing.md#setup)).

## 3. Auth settings

*Authentication → URL Configuration*

- **Site URL**: `https://mrmanifesting.github.io/drippy-beats/`
- **Redirect URLs**: `https://mrmanifesting.github.io/drippy-beats/**` (and `https://localhost:8080/**` for local dev)

*Authentication → Sign In / Providers*

- **Email**: on by default (magic links). **Important:** Supabase's built-in mailer only sends to the email addresses of
  your Supabase organization's members and at most 2 emails per hour. For friends to sign in by email, either add a
  custom SMTP sender (*Authentication → Emails → SMTP Settings*; Resend, Brevo, Postmark… all have free tiers and need an
  account and usually a domain), or use Google sign-in below, which has no such limit.
- **Google** (optional but recommended):
  1. In <https://console.cloud.google.com> create a project → *APIs & Services → OAuth consent screen* (External, app name
     "Drippy Beats", your email) → *Credentials → Create credentials → OAuth client ID → Web application*.
  2. Authorized JavaScript origins: `https://mrmanifesting.github.io`.
     Authorized redirect URI: `https://<ref>.supabase.co/auth/v1/callback`.
  3. Paste the client ID and secret into Supabase's Google provider and enable it. (While the consent screen is in
     "Testing", add your friends' Gmail addresses as test users, or publish the app.)

*Realtime → Settings*: you may turn **off** "Allow public access". Drippy only uses private channels, which always check
the policies above.

## 4. Give the app the URL and key

The app reads, in order: a runtime file `drippy-config.json` next to `index.html`, then the build variables
`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` / `VITE_ICE_SERVERS`. Without a URL and key it stays in guest mode.

- **GitHub Pages** (what the live site uses):
  ```bash
  DRIPPY_SUPABASE_URL=https://<ref>.supabase.co \
  DRIPPY_SUPABASE_ANON_KEY=sb_publishable_… \
  scripts/deploy-pages.sh
  ```
  or put those lines in `.drippy-cloud.env` at the repo root (git-ignored) so every deploy picks them up. This writes
  `drippy-config.json` into the published site (the file is not committed).
- **Local dev**: copy `packages/app/studio/.env.example` to `.env.local` and fill it in, or copy
  `packages/app/studio/drippy-config.example.json` to `packages/app/studio/public/drippy-config.json` (git-ignored).

Then open the site: the **👤 Sign in** button appears in the header (also *Drippy Beats menu → Drippy Cloud*).

## 5. Video chat across networks: STUN and TURN

By default the app uses free public STUN servers (Google, Cloudflare). STUN lets two browsers find a direct path, which
works on most home networks. Behind strict NATs (some mobile carriers, offices, campus Wi-Fi) a **TURN relay** is needed,
otherwise the call shows the other person but no picture or sound.

Set your own list as `iceServers` in `drippy-config.json` (or `DRIPPY_ICE_SERVERS` / `VITE_ICE_SERVERS` as JSON):

```json
"iceServers": [
  {"urls": ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"]},
  {"urls": ["turn:<host>:3478", "turns:<host>:443?transport=tcp"], "username": "<user>", "credential": "<password>"}
]
```

Free TURN options (all need an account, which only you can create):

| Option | Free allowance | Credentials | Notes |
|---|---|---|---|
| **ExpressTURN** (expressturn.com) | free tier (about 100 GB/month at the time of writing) | static username/password from the dashboard | Simplest: paste into `iceServers`. The credentials are visible to anyone who opens the site, so others could use your allowance; the free tier is capped, so the worst case is the relay stops until next month. |
| **Metered Open Relay** (metered.ca) | 0.5 GB/month, 20 GB with a card on file | API key that returns `iceServers` | Would need a tiny server or Supabase Edge Function to fetch credentials (not built yet). |
| **Cloudflare Realtime TURN** | 1,000 GB/month free, then pay as you go | short-lived credentials minted with an API token | The most generous, needs a Cloudflare account and a Supabase Edge Function to mint per-user credentials (follow-up). |
| **coturn** on your own small VPS | your server's bandwidth | your choice | Most control, most work. |

## 6. Test locally

```bash
npx supabase start                                    # needs Docker; prints the local URL and keys
npx supabase db reset                                 # applies the migration
eval "$(npx supabase status -o env | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY)=')"
SUPABASE_URL=$API_URL SUPABASE_ANON_KEY=$ANON_KEY SUPABASE_SERVICE_ROLE_KEY=$SERVICE_ROLE_KEY \
  node supabase/tests/cloud.test.mjs                  # 15 checks: RLS, storage isolation, private channels
DRIPPY_SUPABASE_URL=$API_URL DRIPPY_SUPABASE_ANON_KEY=$ANON_KEY scripts/build-pages.sh /tmp/site
```

Magic-link emails from the local stack land in Mailpit at <http://127.0.0.1:54324>. `supabase/config.jsonc` lists the
local redirect URLs. Google sign-in locally needs `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` / `_SECRET` and
`"enabled": true` in that file.

## Privacy and security notes

- Signed-in users can read other users' display names and colours (needed for rooms), nothing else.
- Cloud projects are private to their owner (bucket and table policies); nobody else can list, download, overwrite or
  delete them, guests can't see anything.
- Rooms are open to any signed-in user who knows the room name; pick unguessable names for private sessions (the app
  suggests random ones). Video and audio go directly between browsers (or through your TURN server), encrypted by WebRTC.
- Signing out keeps local projects and the browser's own data.
