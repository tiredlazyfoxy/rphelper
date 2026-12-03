# Backlog — browser tests for the roleplayer workspace

Captured 2026-12-03 after fast/017–019 (admin browser tests). A rough idea seed, not a plan:
a proposed sequence of fast features, one Playwright spec each, in the same shape as 017–019.

## Why

The browser suite (`frontend/integration_test/`) covers bootstrap, login and the three admin
pages only — nothing in the `app` entry. The other suites already cover a lot:

- Backend pytest drives nearly every workspace route through `TestClient`, plus a two-user
  privacy audit.
- Vitest checks nearly every screen in isolation, with `fetch` stubbed, SSE faked, TipTap
  replaced by a `<textarea>`, clipboard/download mocked.

Browser tests should therefore target what only a real browser on the real stack catches:

- SSE through the Vite proxy;
- the real TipTap editor and dnd-kit drag;
- the real clipboard, downloads and file chooser;
- layout at the 820px threshold and state persisted across reloads;
- search over real FTS5 + vec0 indexes;
- one user's view of another user's data.

## Constraints that shape it

1. **Strict embedding writes.** These answer 409 `no_embedding_model` (502
   `llm_unreachable`) when no embedding model is designated:
   - memo create and body edit;
   - character persona (`sheet`) edit;
   - setup edit.

   Entries degrade instead: they save, with `search_coverage_incomplete`. So most workspace
   specs designate bge and load it on demand (DEC-F018-11), and skip when the live server is
   unreachable.
2. **The chat model is only called when already loaded** (DEC-F018-11, DEC-F018-5).
   Compose, regenerate, stop and translate tests would mostly skip under that rule. See
   Open decision.
3. **The embedding designation is instance-wide**, and specs 04/05 change it. Each
   workspace spec sets or clears it explicitly in its setup; none relies on an earlier spec.

## Proposed specs (build order)

| Fast | Spec | Needs | Covers |
|---|---|---|---|
| 020 | `06-workspace-shell` | none | Signed-out deep links (`/sessions/:id`, `/characters/:id`) go to login. Log out ends the session. The "Page not found" route. Tree collapse and per-character expand survive reload. Below 820px the nav becomes an overlay and closes on navigation. Search, new character and the user menu stay reachable on the collapsed rail. Settings: the two languages save and persist. |
| 021 | `07-characters-setups` | bge | Draft page saves nothing until a name is entered (US-097). Create, then edit name and persona. Archive/restore with "Show archived". Setups via the modal and the inline form; edit, archive/restore. Configuration tab: model, system prompt and tool switches persist; the model list holds only enabled models. |
| 022 | `08-session-record` (core) | none for the record; bge for indexing | See "08-session-record in detail" below. |
| 023 | `09-notes` | bge | Note wall: hidden with no session open; pinning survives reload. Notes at all four levels with the real editor: autosave on blur, emptying a note removes it, a new note goes first in its level (US-102.AC-2). Enable / disable / force and the reach line. Drag reorder persists after reload. |
| 024 | `10-my-search` | bge | Index then query across all five groups (characters, setups, sessions by name, entries, notes) (US-152). Case-insensitive Cyrillic name matching (US-147). A disabled note appears marked disabled. Clicking a result lands on it. Search is reachable from the collapsed rail. |
| 025 | `11-export-import` | none | Real download and file chooser. Own-data export → import arrives as new items, and importing twice duplicates (US-136). Character export/import. A session imported into a chosen character takes that character's persona and keeps its name (US-150.AC-5). |
| 026 | `12-privacy` | none | User B opening user A's `/characters/:id` and `/sessions/:id` gets "not found". A's items never appear in B's tree, search or session list (FEAT-019). |
| 027 | `13-assistant` | chat model | Compose streams into the live reply. Stop keeps the partial text as a candidate. Regenerate. Settling a candidate. The thinking block tucks away. The character page's first message gets a reply (US-117.AC-3). Translation: pending indicator, second flick instant from cache, an edit discards the cache. See "13-assistant offline tests" below. |

### 08-session-record in detail

A session is started via the API, then recorded by hand:

- partner blocks, and own turns appended without composing (`POST …/zone/messages`);
- kind-switch alternation;
- settle, and the discussion collapsing after it;
- the `(( ))` settle-preview sentences;
- a wholly parenthesised message settling as a decision.

Settled entries:

- edit in place;
- delete with confirm (US-149);
- copy as plain text through the real clipboard, with `*actions*` stripped;
- re-open the last entry;
- discard an empty zone.

Session-level behaviour:

- rename from the tree and from the header; an empty name falls back to the start date
  (US-150/151);
- the tree orders sessions by last use, and a rename does not count as use;
- archive and restore a session;
- the session configuration modal persists;
- the model is captured at creation (US-139);
- with no designation, an entry still saves and the coverage banner shows (US-112).

### 13-assistant offline tests

These need no chat model:

- a model on an unreachable server fails visibly and keeps the text;
- no enabled model, or no chosen model, refuses the send with its reason (US-107, US-144);
- the web-search indicator follows the configuration (US-073.AC-2).

## Shared setup

- Each spec creates its own roleplayer (`uniqueUsername`). That keeps trees independent and
  gives isolation for free.
- A `workspaceBaseline()` fixture would:
  - register the live server;
  - enable the chat model;
  - set or clear the embedding designation explicitly.
- Each workspace screen gets its own page-object module (DEC-F017-5).
- Locate elements by role and label. The app has a single `data-testid`
  (`translation-pending`).

## Deliberately out

- Web-search results: they need `SEARCH_CSE_*` credentials.
- Which tool the model picks (memo/session search): real models are nondeterministic.
- D-02 (a streaming reply is not editable, US-115.AC-1): record it as a `test.fixme` citing
  the defect, not as a failing test.

## Open decision — the chat model in 027

- **(a)** Keep the rule: call Qwen only when it is already loaded. Compose tests mostly
  skip.
- **(b)** Load Qwen on demand, like bge. Recommended. Confine it to the last spec, with a
  long timeout, and assert structure rather than wording. Loading Qwen evicts bge; bge then
  reloads on the next embed without evicting Qwen.
- **(c)** A fake chat seam for the test backend. This contradicts the user's "no fake
  server" (DEC-arch-live-llm-server-1). Fakes exist only as in-process
  `dependency_overrides` in `backend/tests/`.

## Notes

- Size: eight fast features, built one by one with a commit after each, like 017–019.
- Unresolved labels to check at plan time:
  - `SEARCH_LABEL`, `SEARCH_BOX_LABEL`, `RULER_LABEL` and `IMPORT_INPUT_LABEL`;
  - the character create/save buttons;
  - the note delete label;
  - the translate control's label.
- Related: FEAT-006..020; `frontend/integration_test/AGENTS.md` § Conventions.
