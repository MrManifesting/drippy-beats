# Share links, comments, versions and cloud sync

Send a beat to friends as a link. They hear a bounced preview in any browser and leave comments pinned to the exact
moment, and the comments show up as pins on your timeline. Every cloud save is kept as a version you can go back to.
Cloud saves autosave, wait while you're offline and warn you when another device changed the same beat.

Everything here needs a Drippy Cloud account (👤). The database needs the share migration once (see
[Setup](#setup)). Until then the studio keeps the plain cloud save and says "needs the database update".

## Share a beat

1. Press **🔗 Share** in the header (or *Drippy Beats menu → Share Beat…*, or Spotlight "Share").
2. Give it a title, keep **Allow comments** ticked, press **🔗 Create share link**. The song is bounced from bar 1 to
   the end as a 128 kbps MP3 (a mono WAV if the MP3 encoder can't load) and uploaded. It takes about as long as the
   song.
3. **Copy** the link (`…/drippy-beats/listen.html?s=<token>`) and send it. **Open** shows the page your friends see.
4. Changed the beat? **↻ Update preview** bounces it again. The link stays the same.
5. **Delete** turns the link off right away and removes the preview and its comments.

Your project file stays private: the link only reaches the preview MP3, the title, your display name and the
comments. Anyone who has the link can listen and comment, so share it like you would a private video link.

## The listen page

- A big play button, the waveform (click or drag to jump), the time, and orange pins where people commented. Hover
  a pin to read it; click it to jump there.
- **Comment**: pause (or click the waveform) at the moment, type your name and the comment, press **Post**. The time
  box fills from the playhead; you can also type a time like `1:05`. The name is remembered in that browser.
- No account needed. A friend who is signed in to Drippy Beats on the same site is remembered as the author.
- New comments from others appear every 20 seconds. Comments the producer marked done show **✓ done**.
- It works on phones (the form stacks).

## Comments in the studio

- New comments pop up as a toast (checked every minute while the studio is open).
- **Pins on the timeline ruler** at the moment each comment is about. Comments close together share one pin with a
  count. Click a pin: **▶ Play from here**, **✓ Done** (hides the pin), **✕** delete.
- *Share → Comments* lists them all with **Show done comments**, jump buttons, done/reopen and delete. **Reply**
  posts on the listen page under your display name at the time you choose.

## Versions

*Share → Versions* (or *Drippy Beats menu → Version History…*, or **🕘 Versions of this beat** in the account drawer):

- Every cloud save is a version: **⟳ autosaves**, **💾 saves** and **named versions** (type a name, press
  **Save version**). **✎** names or renames one.
- **Restore** opens an old version and makes it the newest cloud copy. Unsaved changes are saved as a version first,
  so nothing is lost; the version you had stays in the list.
- **Pruning** keeps the free plan small: the 5 newest autosaves, the 10 newest saves and 10 named versions per beat,
  and at most 300 MB of versions per account (the oldest go first). The version that is open now is never
  removed.

## Cloud sync

The chip next to the header buttons shows the beat's cloud status. Click it to act.

| Chip | Meaning | Click |
|---|---|---|
| ☁ Not in cloud | Never saved to the cloud from here | Save now |
| ☁ Unsaved · autosave on | Edited; autosave is coming | Save now |
| ☁ Saving… 40% | Uploading | – |
| ☁ Saved 2 min ago | The cloud has this version | – |
| ☁ Offline · 1 waiting | No connection: the save waits in this browser (it survives a reload) and uploads by itself when you're back | Try now |
| ☁ Newer copy in cloud | Another device saved this beat; you haven't edited since | Open the newer copy |
| ☁ Conflict: choose a version | You and another device both changed it | Choose |
| ☁ Sync problem | A save failed; the toast and the Versions tab say why | – |

- **Autosave** (on by default, after the first cloud save; switch it off in *Versions*): saves 30 seconds after you
  stop editing, at the latest 4 minutes after the first unsaved change, and at most every 2 minutes. It pauses while
  recording and in a co-producing room (the room saves itself). Beats over 45 MB with their samples are not
  autosaved.
- **Conflicts**: each save says which revision it started from. If the cloud has moved on, you choose:
  - **Keep mine**: your version becomes the cloud copy; theirs stays in Versions.
  - **Use the cloud copy**: yours is saved as a named version ("My copy (…)"), then theirs opens.
  - **Decide later**: nothing changes until you click the chip.
- The studio checks for newer copies when the tab gets focus, when the connection comes back and when you open a
  beat.

*Help → Walkthroughs → Share, comments & versions* shows all of this in the app.

## Setup

Run `supabase/migrations/20261129200000_drippy_share.sql` once (SQL editor, or `npx supabase db push`). It is safe to
run again. Check it worked:

```sql
select to_regclass('public.project_versions') as versions, to_regclass('public.shares') as shares, to_regprocedure('public.commit_project_save(text,text,real,bigint,text,integer,text,text,text,boolean)') as save_fn;
```

All three columns must be filled in (not `null`).

## How it works

| Piece | What it does |
|---|---|
| `projects.revision`, `saved_by_device` | A counter for compare-and-set saves; the device name shown in conflicts |
| `project_versions` | One row per saved file (`<user>/<project>/v/<revision>-<stamp>.odb` in the private `projects` bucket). Owner-only RLS; only `label` can be changed |
| `commit_project_save(…)` | Checks the base revision, moves the project to the new file, adds the version, prunes, and returns the paths to delete. Returns `{conflict: true, …}` instead when another save got there first |
| `restore_project_version(…)` | The same compare-and-set for a restore |
| `shares` | One row per link: a 32-character random token, title, duration, peaks for the waveform, the preview path. Owner-only RLS, at most 20 per account |
| `share_comments` | Name, text, time, done. Owners read, resolve and delete; signed-in authors read and delete their own |
| `get_share(token)`, `add_share_comment(…)` | The only way in for listeners (security definer, granted to `anon`). Limits: 300 comments per share, 20 per minute, 500 characters, the time clamped to the song |
| `shares` bucket | Public read for previews (15 MB, audio only); owners write in their own folder. Nobody can list the bucket |
| `cloud/sync/CloudSync.ts` | Autosave timer, conflict dialog, offline queue (IndexedDB `drippy-sync`), status chip |
| `cloud/sync/SyncPlanner.ts` (+ test) | The pure rules: timing, error kinds, queue merging, chip text |
| `cloud/share/*` | Preview bounce, share panel, comment polling, timeline pins |
| `public/listen.html/.css/.js` | The listen page (plain script, no build step) |

Tests: `supabase/tests/share.test.mjs` (RLS, RPCs, limits, pruning, conflicts; 21 checks against a local stack) and
the browser end-to-end run (save, autosave, versions and restore, share and listen page comments, timeline pins,
offline queue across a reload, a two-device conflict, deleting a link).
