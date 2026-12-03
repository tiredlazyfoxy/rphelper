# Backlog — a failed Sync says what failed

Captured 2026-12-03 during the fast/019 browser tests. A rough idea seed, not a plan.

## Observed

When Sync on the admin Database page fails (error code `schema_apply_failed`, HTTP 500),
the backend sends the error with no message, so the page's failure panel shows only the
client's generic fallback ("HTTP 500"). US-018.AC-7 ("shown that it failed") is met, but
the text tells the administrator nothing about what failed.

## Idea

Give `schema_apply_failed` a message (e.g. which table and which step failed) so the
failure panel can say it. `docs/architecture/backend-structure.md` § The error model says
the default message is decided per code; none is recorded for this one.

## Notes

- Likely size: fast feature.
- Related: FEAT-005, US-018.AC-7; the browser spec deliberately does not pin the wording (DEC-F019-5).
