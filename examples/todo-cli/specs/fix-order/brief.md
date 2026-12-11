---
kind: light
type: bug
status: shipped
branch: funtomd/fx-1
started: 2026-12-11
shipped: 0e1d2c3
updated: 2026-12-11
verdict: APPROVED
reviewed: 2026-12-11
blockers: 0
agreed_by: alex
agreed_at: 2026-12-11
---

# Brief: the store reads a list its editor saved with a byte-order mark

State: done
Questions: none — the refusal has one cause, the mark at the start of the file, and the fix removes it in the read.

## Behaviour

The store reads a task list whatever editor saved it. When the store file begins with the UTF-8
byte-order mark that Notepad and Windows PowerShell write, the command sees the same list it sees
without one, prints it and exits 0; it no longer refuses the file for the mark alone. The mark belongs
to the file's encoding and not to its data, so no command's answer depends on which editor last
touched the list, and a reader who opens the file in an editor and saves it has not broken the
commands.

## Acceptance

1. WHEN the store file begins with the UTF-8 byte-order mark and holds one task THEN `list` SHALL
   print that task's line and exit 0 (check: `'[{"id":1,"text":"first","done":false,"created":"2026-12-11T00:00:00.000Z"}]' | Set-Content -Path tasks.json -Encoding UTF8; node src/cli.js list`).

## Out of Scope

- Every other encoding: a store file in UTF-16 or with a broken byte sequence stays unreadable and is
  refused with `E_STORE_UNREADABLE`, because the mark is the only prefix the reader strips.
- What the store writes: the command keeps writing the file without a mark, so its own output is
  byte for byte what it is today.
- The shape of a task: the four fields and their validation do not move.

## Verification

Run from `examples/todo-cli`. After the fix the first command prints `1. [ ] first` and exits 0; on
the tree as it stands today it prints `E_STORE_UNREADABLE` and exits 1. The example's suite and the
check stay green.

```powershell
'[{"id":1,"text":"first","done":false,"created":"2026-12-11T00:00:00.000Z"}]' | Set-Content -Path tasks.json -Encoding UTF8; node src/cli.js list
npm test
```

From the repository root the tree reports no finding at `critical`:

```powershell
node bin/speclevel.js check examples/todo-cli/specs
```

## Diagnosis

- Command: `'[{"id":1,"text":"first","done":false,"created":"2026-12-11T00:00:00.000Z"}]' | Set-Content -Path tasks.json -Encoding UTF8; node src/cli.js list`
- Exit: 1
- Observed: `E_STORE_UNREADABLE`, the store's message that the file at `…\tasks.json` is not a JSON array of tasks
