# Fast feature 020 — config-bar-above-composer — outcome

## Product

- UC-077, US-105 (title, story, AC-1, AC-2), UC-050 alternate flow: delivered with modification, settled with the user. The roleplayer now chooses the session's model from the controls directly above the place where they write their message, not from the session's header. The wording "from the stream's header" / "in the header" should name that new place. The behaviour does not change: the choice is the session-level override and it persists.

## Architecture

- `workspace-shell.md` § "The model picker": the select, its tool indicators and the door to full session configuration move from the session's header (after the title row) to directly above the session composer, inside the stream's centred column. They are shown wherever the composer is shown, and only once the stream itself is shown. The title row stays at the top of the screen. Rewrite the "above the stream, in the session's header" placement and the closing sentence about what "the header carries" to match. Reason: user decision. In a long session the header scrolls out of view, and the composer is where the roleplayer is working.
- `workspace-shell.md` § "Geometry", and the stream / current-zone anatomy: the stream's column now holds the configuration bar between the current zone and the composer.
- `frontend-structure.md` component list, and any `quick-reference.md` line that places the session configuration bar in the session header: describe it as rendered by the session stream directly above the composer, supplied by the session screen.

## Decisions

- DEC-F020-1 — The whole configuration bar moves to directly above the session composer (supersedes DEC-017-16 in part)
- DEC-F020-2 — An optional slot on the session stream, rendered just before the composer
- DEC-F020-3 — The bar keeps loading its own data; its reads start once the stream is ready
- DEC-F020-4 — The title row stays at the top; only the bar moves
- DEC-F020-5 — The bar is shown exactly where the composer is shown
- DEC-F020-6 — The "no enabled model" sentence stays below the text area; the composer is untouched
- DEC-F020-7 — Tests check placement by document order, with no new test hook
- DEC-F020-8 — A Playwright spec extends this feature, numbered 06
- DEC-F020-9 — The new helpers are Test files written by the test-coder; there are no Source files (departs from DEC-F017-1 / DEC-F017-4 for this feature only)
- DEC-F020-10 — No red gate for the spec; a failure after the spec is confirmed sound is a CODE fault
- DEC-F020-11 — Browser geometry is compared with bounding boxes against `.app-stream`'s box, with a 1 px tolerance
- DEC-F020-12 — Spec setup and locators: 1280x720, a named session with 40+ long partner entries, the group as the anchor

## Observations

_appended by coder / fixer / reviser; each bullet tagged [product] | [architecture] | [decision]_
