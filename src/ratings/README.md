# Scoresheet review

Open **Scoresheets** in the admin dashboard. Drop the original PDFs or a previously exported CSV, review warnings, edit the preview and export the matches to a CSV. The preview is held in memory. Closing or reloading the page discards it. Keep the downloaded CSV to preserve edits.

The original PDFs remain local. The review screen reads only IDs and names from the master library. No PDF, match rows or extracted text go to Supabase. A confirmed publication includes source hashes and rating settings in its private run metadata. The identity directory, aliases, decision log and rating preferences are kept in localStorage. Draft runs are kept in IndexedDB on this browser. The archive holds derived ratings, aggregate counts, match impact summaries, the event log, source file identifiers and settings. Raw scorecards remain in memory and local CSV files. The CSV uses a hash to identify the source PDF and separate ordered rows for matches, innings, batting, bowling and falls. Re-import recalculates derived fields and warnings. PDF page text is available only while reviewing the original PDF.

## Name review

In **Upload & Review**, choose `reports/player-names.csv` and `reports/scoresheets-linked.csv` together, accept the identity restore in a new browser, and open **Ratings**. The approved batch contains 29 committed matches. A newer names backup can extend a matching history. Conflicting histories are rejected. Keep your most recent files if you make later changes. The unlinked Phase 1 CSV remains readable.

Use **Name Review** to confirm suggestions. One accepted alias can cover many raw rows. A split requires choosing or creating distinct profiles and assigning all visible lines. Use the per-side assignment shortcut only if the evidence supports it. Future matches with a split spelling require fresh decisions. Earlier assignments are preserved in exported scorecard CSVs. Never rely on a team name across matches.

Use **Names** to see the decision history, preview changes and download a portable backup. Impact totals cover only the currently loaded sheets. Keep the latest names backup and the exported scoresheet CSV together. For a new browser, restore the names backup first. Local alias history includes identity IDs and counts of assignments, without match hashes, team names, dates of play or scores.

Scorecard edits clear the affected card's assignment slots. Changing an alias invalidates the affected match commits. **Commit** marks a validated card for the next phase in memory. Export the CSV again after a commit. A re-import checks all links against the current aliases and any unresolved names prevent commitment. The player pool shows newly created local profiles for review. Approving a player in the existing pool form shares that player's profile with the auction. No match rows are sent.

Generate a name report with `node scripts/report-names.mjs path/to/scoresheets.csv path/to/player-names.csv`. Without arguments this reads the reviewed pair in reports. The unlinked export remains separate.

## Phase 3 drafts

The engine reads every committed, non-voided match on each recalculation. Changes to settings, priors, overrides and committed matches rebuild the draft. The previous overall is taken from the last local run. Click a player to inspect their match history, exposure counts, rates, percentiles, weights and the result of shrinkage. No draft appears in the auction or audience view.

The impact model first estimates batting, bowling and fielding with capped, exposure-weighted percentiles. When a pool is empty, its prior applies. Without scouting, each skill starts at the floor and earns the neutral prior through participation. Unrated skills still count. Overall combines average match impact (70% after percentile conversion and shrinkage) with blended skill (30%). Fewer than five matches means Provisional with the default settings. Players with no matches are unranked and excluded from health checks.

A two-sided player earns one appearance, both sides’ contributions and no win factor. The summary displays ball-weighted opposition quality and retains the factors used in each innings. A confirmed second batting turn counts separately. Each real dismissal incurs a flat cost. The reviewed hit wicket earns normal wicket credit. Hero ties share the bonus equally. Each player in the tie earns one award.

The Ratings page supports sorting by rank or absolute change, comparing earlier drafts and exporting the selected rows. Rankings group players within the configured margin of the highest remaining score and use impact to order each group. Detail shows the individual match and dismissal credits. Changing any rating setting or player preference with committed matches loaded creates another draft. The browser keeps legacy runs for comparisons.

Void and restore changes must be exported to keep them. Re-parsing requires the matching original PDF and replaces reviewed values for that file after confirmation. Recheck the corrections and links before committing again.

Run `npm run ratings:draft` for a fresh calculation from the local reviewed CSVs using the default settings with no overrides. The command writes `reports/ratings-draft.csv`, `reports/impact-matches.csv`, `reports/impact-wickets.csv` and a comparison in `reports/ratings-draft.md`. It stores each derived run in `reports/impact-runs/`. The CSV uses the previous CLI draft, falling back to `reports/baseline/run.json` on first use. The report always uses that original baseline where available. CLI and browser archives stay separate. Keep these local files private.

### Pure batter

In player settings, select **Pure batter** to count batting and fielding. The batting share of the batting and bowling blend becomes 100%. Bowling priors, runs conceded and wicket points are excluded. The player’s spells stay on the scorecard and are left out of bowling benchmarks. Export **Names** to carry the setting to another browser. It follows the player ID, including when two players share a printed name. Export the linked matches too so the individual assignments are preserved.

## Phase 4 · Publishing and prices

In **Scoresheets → Ratings**, load the reviewed CSV pair. A draft previews prices using the full 0–100 scores, before display rounding. Check **Settings** for the price endpoints, step, rating anchors and card colours. A player’s optional price override uses whole lakh in multiples of 50. Published cards show the change from the last publication. The admin table compares local draft runs.

**Publish ratings** shows the counts of changed player ratings and prices, any health warnings and the number of automatic links. Existing master IDs win. An older pool entry without one can link by a unique exact name after case and whitespace normalization. An ambiguous entry stays separate. Confirming pins the snapshot to the upcoming auction and establishes the two 100 cr purses. Clear any picks to publish a replacement before starting. Changes to drafts do not change the pin. A new player without a published card receives the frozen minimum.

## Phase 5 · Captain Setup

Open **Captain Setup** from the dashboard. Add reviewed players from the published list or use the existing player pool. Leaving the squad size blank permits unlimited squads. Picks are optional. Each captain takes one slot. Strength sums the published overall scores on the roster. A swap refunds the previous price and charges the replacement atomically. Ledger entries are in whole lakh. The existing auction views receive crore equivalents.

Use **Start Auction** in the status bar to lock the picks, including any empty slots. Opening the auction view only changes the screen. Pausing leaves the lock in place. After ending, **New Match** creates a fresh auction with empty squads and the last published ratings. To change prices for the new auction, publish a new draft before making picks.

## Deployment

- For a Supabase project with the existing Auction Nexus schema, apply the pending files in `supabase/migrations` once in ascending filename order. The fourth migration limits writes to verified admins and keeps the broadcast readable by the audience. The third migration requires the existing singleton `auction_state` row with ID 1. Avoid rerunning the original seed script on existing auction data.
- Give the intended Supabase Auth admin account the server-managed boolean `app_metadata.ratings_admin` value `true`. Sign in again at `/admin/login` after changing this permission. The production dashboard verifies the account with Supabase Auth before starting admin sync.
- The database stores the public card snapshot with the run and pins it to a new auction record. It archives the previous publication and keeps the existing broadcast record in sync in a single transaction. Only public card fields are copied to the broadcast. Charging a player missing from the master library registers that pool identity to satisfy the ledger foreign key. Existing master profiles are preserved.
- Only the isolated browser test uses the mock build mode with Supabase disabled. Production admin pages require the configured backend.

## Verification

- `npm run audit:scoresheets` reads the local PDFs and regenerates `reports/scoresheets.md` and `reports/scoresheets.csv`. Keep edited CSVs separate from this generated export.
- `npm test` checks the original PDF fixtures and verifies all match data survives CSV export and import.
- Optional isolated checks use `@electric-sql/pglite` and `playwright-core` available through Node's module search path. Run `node scripts/test-scorecard-db.mjs` and `node scripts/test-scorecard-browser.mjs` with Edge installed after generating the reports. Neither connects to the live database.

## Interpretation

Ball tolerance defaults to one. An invalid overs digit of 6–9 is reconciled only if both independent ball counts agree. Syntactically valid but conflicting overs remain flagged. A hit wicket without a named bowler is attributed only when the bowling column leaves one unique unmatched wicket and the dismissal and fall records support it. The evidence is labelled as inferred. No other unfamiliar dismissal is inferred. Names remain raw even when spellings or first names match.