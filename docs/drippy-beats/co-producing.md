# Co-producing live

Two or more people edit **the same beat at the same time**, each in their own browser. Notes, patterns, the Channel
Rack, the mixer, devices, automation, markers and Freestyle recordings sync as you make them.

<p align="center"><img src="../../assets/drippy-beats/co-produce-live.png" width="900" alt="Co-producing: sync pill, who's here and a friend's cursor"/></p>

## Use it

1. **Sign in** with 👤 (magic link or Google). Co-producing needs an account so that only people you invite get in.
2. In the account drawer, **🎛 Co-produce live**: name the session and press **Start**. The beat you have open
   becomes the room's beat, and the **invite link** (`…/drippy-beats/?collab=<room>&invite=<code>`) is copied.
3. Send the link to a friend. They open it, sign in, and land in the same beat. If they had unsaved work open,
   they are asked first.
4. Your rooms are listed in the drawer. **Open** rejoins one. If nobody else is online, the beat loads from the
   room's saved snapshot.
5. **Leave** (in the pill menu or the drawer) saves the room, then leaves. The beat stays open as your own copy.

*Help → Walkthroughs → Co-produce live* shows all of this in the app.

### What you see

- **The sync pill** at the bottom centre shows the status:
  - **Live**: every edit is sent right away.
  - **Live · saving**: the snapshot for late joiners is being saved.
  - **Syncing…**: catching up after joining or reconnecting.
  - **Reconnecting… your edits are kept**: edits wait, merged, and go out when the connection is back.

  Next to it are the faces of who's here. Click the pill to see who's in which panel, copy the invite, or leave.
- **Cursors**: each person's pointer shows in their colour with their name. Cursor positions are relative to the
  panel they point at, so a cursor lands in the right place even when your screens differ.
- **Who's editing where**: the panel headers and the room list show who's working in the Playlist, the Mixer, the
  Editor and so on (openDAW's room awareness).
- **Chat and video** are in the chat tab on the right edge, just like Drippy rooms.

## How it works

| Piece | What it does |
|---|---|
| openDAW `YSync` | Maps the project's box graph onto a Yjs document. This is the same code openDAW's live rooms use, unchanged. |
| `cloud/collab/CollabTransport.ts` | Sends Yjs updates and awareness over a message bus: merges pending updates, cuts large ones into 48 KB chunks (paced, reassembled in any order), retries failed sends, and runs the join handshake (state vector → one peer answers with the missing part, then the joiner sends back whatever only it had). |
| `cloud/collab/DrippyCollab.ts` | The bus is a **private Supabase Realtime channel** `collab:<room id>` (broadcast with acks plus presence). It loads the Storage snapshot, syncs, then opens the project: the owner populates an empty room, everyone else joins. |
| Snapshot | Whoever joined first saves the whole Yjs state to Storage (`collab/<room>/snapshot.bin`) 8 s after the last change, and again on leave. That way people can join when nobody else is online. |
| Samples | Recorded or imported audio is uploaded as `collab/<room>/samples/<uuid>.zip` (openDAW's AssetZip format). Others download it through the sample provider chain, retrying while an upload is still running. No WebRTC is needed. |
| `cloud/collab/CollabOverlay.ts` | The sync pill, its menu, and the cursors. |

### Security (Supabase)

`supabase/migrations/20261129120000_drippy_collab.sql` adds:

- `collab_rooms` and `collab_members`, with row level security: members see only their own rooms and fellow
  members. Members can leave, and owners can remove people.
- `create_collab_room(name)` and `join_collab_room(room, code)`, both security definer and for signed-in users only.
  Joining requires the room's 122-bit random invite code. Nobody can insert a membership directly.
- Realtime policies on `realtime.messages`: only members of a room can receive or send on `collab:<that room>`.
- A private `collab` storage bucket (50 MB per file): members read and write `<room>/…`, and only the owner deletes.

**Anyone signed in who has the invite link can join.** Share it only with people you trust.

## Setup for the site owner

Run the migration once in the Supabase dashboard; see [cloud-setup.md](cloud-setup.md#2-create-the-tables-bucket-and-policies).
Until it has been run, *Start* says "Co-producing isn't set up on this site's Supabase project yet".

## Tests

- `src/cloud/collab/CollabTransport.test.ts` (8 unit tests, in-memory bus):
  - chunking out of order;
  - two-way convergence;
  - a 160 KB update in more than 20 chunks with shuffled delivery;
  - a late joiner, where only one peer answers and offline edits flow back;
  - being alone in the room;
  - failed sends that are retried and merged;
  - awareness relay and leave.
- `supabase/tests/collab.test.mjs` (10 checks against the local stack):
  - room creation, and anonymous users refused;
  - outsiders can't see rooms, members or invite codes;
  - a wrong code is refused, and direct membership inserts are blocked;
  - joining with the code works;
  - storage: members read and write, outsiders are blocked, only the owner deletes;
  - the private channel works for members and refuses outsiders;
  - leaving removes access.
- End to end with two headless Chrome browsers against the local Supabase stack (`collab-e2e.mjs`, 18 checks):
  - the host goes live; a bad invite is refused; the guest joins with the same project;
  - edits sync both ways: a step-sequencer edit from the host, and a tempo change applied through the AI panel by
    the guest;
  - the guest's cursor and panel appear; the pill shows *Live · 2 here*;
  - a Freestyle take recorded by the guest plays on the host, with its audio fetched from Storage;
  - leave and rejoin work, and a late joiner with nobody online gets the latest state from the snapshot.

## Limits

- **It hasn't been tested against the production Supabase project.** Everything above ran against a local Supabase
  stack. Production starts working once the migration has been run.
- Supabase free plan: 200 concurrent Realtime connections, 100 messages per second per project, 1 GB storage.
  Large first syncs are chunked and paced, so a big project can take a few seconds to arrive.
- Two people changing the *same value* at the same moment: the last write wins, as in openDAW live rooms.
  Undo is per person.
- The snapshot keeps the whole edit history of the Yjs document, so it grows with long sessions.
- Soundfonts and WCLAP plugins are not uploaded. Use the built-in or Drippy instruments in shared beats.
- Video calls have the same limits as Drippy rooms: the media path wasn't tested here, and strict networks need TURN.
