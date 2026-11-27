# Refresh the employee Fanpage directory

Read the `CHECK LIST` sheet (A: employee, B: Page name, C: hyperlink or URL,
D: tracking status, E: topic, H: note). Merged employee cells are supported.
Workbook formulas and instructions are not executed. Post counts and the history
sheet are not imported by this directory refresh.

```powershell
node scripts/extract-checklist.mjs "C:\path\checklist.xlsx" data/import/current-checklist.json
node node_modules/tsx/dist/cli.mjs scripts/refresh-checklist.ts data/import/current-checklist.json
# Review data/import/checklist-refresh-preview.json before applying:
node node_modules/tsx/dist/cli.mjs scripts/refresh-checklist.ts data/import/current-checklist.json --apply
```

The importer matches Facebook identity first, then an unambiguous display name.
It never matches by spreadsheet row number. Existing Page IDs, credentials,
user profiles, posts and historical checks are retained. Valid new links update
the directory. Blank or invalid links preserve any existing link; ambiguous
names are listed for review rather than guessed. New Staff use the existing
local import onboarding convention and can be managed in the Admin user screen.

Assignments in the checklist replace assignments for the matched Page. Old
imported Pages absent from the checklist lose assignments for employees covered
by the new checklist. Their records and history remain visible to Admin.
Ambiguous Page records retain their previous assignments pending clarification.
Manually created unrelated Pages are preserved.

Local JSON mode creates `data/backups/before-checklist-refresh-*.json` before
applying changes. The result and unresolved rows are saved in
`data/import/checklist-refresh-result.json`. These files, the input workbook,
database contents and credentials are excluded from Git. PostgreSQL mode uses
the application's transactional store mutation; database backup is managed
separately by the database operator.

The shared date picker renders its popup in a body portal, positions it inside
the viewport above or below its trigger, and follows resize/scroll events. This
avoids clipping by the Posts filter panel without changing that panel's layout.
