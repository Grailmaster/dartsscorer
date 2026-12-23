# Dartsscorer

A steel darts scorer for one thrower and many dart sets: leagues, round robins, cups, Elo, TOP and a collection. It runs in the browser, works offline, and keeps all data on the device unless sync is switched on.

## Commands

- `npm install`, then `npm run dev` to work on it
- `npm test` runs the rule, season, storage and archive tests
- `npm run build` writes the finished app to `dist/`; `npm run preview` serves it locally
- `npm run single` also writes `Dartsscorer.html`, the whole app in one file that opens with a double click
- `DEMO=1 npx vitest run tests/demo.test.ts` rebuilds `docs/demo-backup.xlsx` (72 invented sets, a finished season, a cup)

Publish the contents of `dist/` on any HTTPS address. Moving to another address starts with empty storage: export a workbook first and restore it there.

## Structure

- `src/domain`: rules only, without screen or storage. A match is a starter plus a list of darts; `replay` derives everything else.
- `src/data`: IndexedDB, commands, Excel reading and writing, backup.
- `src/ui`: screens.

## Differences from the specification (v1.2)

- Each match stores its darts, revisions and result in one record. There is no separate event table; standings, Elo, TOP and records are always recalculated.
- Backups restore in one database transaction. The previous data stays available under Data & backup.
- A backup is refused if a sheet was edited, because its checksum no longer matches. Checksums detect damage, not forgery.
- Leagues can have two or three divisions as well as four or more.
- Double-out suggestions follow a common checkout chart first, then the sorting rule in FIN-01.
- TOP replaces the 80th percentile of TOP-02: points per visit in all visits that start above 170, last 2,000 scoring darts, corrected for the form of the day, with a ± range. See `topTable` in `src/domain/rating.ts`.
- Drift compares 5 and 7 (left) with 1 and 3 (right) in visits above 170, over the same last darts as TOP. It is not part of any strength value.
- Elo uses wider, chess-like numbers: start 1800 to 2800, K 80, and 4000/3 instead of 400 in the formula. Win chances are the same as in the specification. Older data and backups are converted.
- The estimated start Elo combines the first 9 average with a mild weight for the 20/19 rate when the list has both. Importing again refreshes it for sets that have not played yet.
- Cups can use a different number of legs in each round.
- Photos are stored at 900 pixels. The original file is not kept.
- The caller uses the English voice of the device. No recorded number pack is included.
- Not built yet: Swiss, groups, World Championship calculator, Cricket, drills, bots, set comparison, brand logos, confidence intervals, saved filters, choice of table columns, and statistics filters for division, round, set-up version and starter.

## Tied matches, flags and statistics

- Before a deciding leg the app asks who throws first: bull-off, usual order or drawing lots. A drawn match with a fixed number of legs can stay a draw, go on for one leg, or be settled at the bull. For Elo a match settled at the bull stays a draw.
- The flag of a dart set follows its brand (`src/domain/brands.ts`) unless another one is chosen. Flag images: [flag-icons](https://github.com/lipis/flag-icons), MIT licence, Copyright (c) 2013 Panayiotis Lipiridis.

## Sync

Optional. Each device reads and writes one private GitHub repository with a fine-grained key that opens only that repository (`src/data/sync.ts`). Files are compared record by record with the state both sides last agreed on, and merged (`src/data/merge.ts`). The key stays on the device and is never part of a backup. Running matches and settings are not sent.
