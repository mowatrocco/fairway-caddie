# Fairway Caddie

A personal GPS caddie for South Head Golf Club, built as an iPhone web app (PWA).

## Where things are

| Folder | What's in it |
| --- | --- |
| `src/pages/` | The four tabs (Caddie, Round, My Bag, Stats) and Settings |
| `src/components/` | Reusable pieces: club editor, form fields, sliding panel, icons |
| `src/lib/calculations/` | Distance maths: units, carry vs total, club gaps |
| `src/lib/storage/` | On-phone saving (IndexedDB), backup and restore, data checks |
| `src/lib/geo/` | Distances (GeographicLib), green front/middle/back, shape maths |
| `src/lib/course/` | Course features, hole checklist, GeoJSON import/export |
| `src/lib/gps/` | GPS capture and accuracy grading |
| `src/lib/mapping/` | The map adapter (only file that knows about MapLibre) and LINZ key handling |
| `src/lib/rounds/` | Scoring maths, and logged shots: linking each shot to where it finished, distances, club lines |
| `src/lib/caddie/` | The caddie engine: club model, lies, shot simulation, scoring, strategies, what-ifs and the chat |
| `src/lib/terrain/` | Ground heights from LINZ (Terrain-RGB) and slope helpers |
| `src/lib/analytics/` | Stats across rounds, club distances learned from logged shots, and the chat's answers about your golf |
| `src/data/` | Your starting bag; course files go in `data/courses/` |
| `src/state/` | How edits flow through the app and get auto-saved |
| `src/tests/` | Unit tests |
| `tests/e2e/` | Browser test that clicks through the app at iPhone sizes |

## Commands (run in Terminal, inside this folder)

| Command | What it does |
| --- | --- |
| `npm install` | Downloads the libraries the app needs. Run once. |
| `npm run dev` | Starts the app on your Mac at the address it prints. |
| `npm test` | Runs the unit tests. |
| `npm run build` | Makes the finished app in `dist/`, ready to host. |
| `npm run test:e2e` | Browser test of the main app (needs Google Chrome; run `npm run build` first). |
| `npm run test:e2e:map` | Browser test of the course-mapping screen. |
| `npm run test:e2e:stats` | Browser test of the Stats tab, late GPS and damaged-data recovery. |
| `npm run test:e2e:caddie` | Browser test of the Caddie screen with simulated GPS and offline photos. |

## Rules the code follows

- All distances are stored in metres. Yards are only for display.
- Carry and total are separate fields and are never swapped. A distance whose type isn't confirmed is kept as "rough" and marked ≈.
- The caddie never shows advice it can't back with real data.
- Club advice is worked out by fixed TypeScript rules, not AI: the same inputs always give the same answer. A distance not yet marked carry or total is used as carry and the advice says so. Wind comes from your wind buttons (rules of thumb for carry, drift and roll); slope comes from LINZ ground heights when they've loaded. The card says which are included.
- Everything stays on the phone. The only things fetched are LINZ map photos, which are kept on the phone (Cache Storage) so the map works with no signal.
- GPS runs only while the Caddie or course-map screen is open and the app is on screen. Distances are never shown as plain numbers when GPS is worse than ±10 m or more than 20 s old.
- The LINZ map key is stored on the phone only, never in the code or in backups.
- Every course feature carries a trust label: Official, Verified on course, Traced from imagery or Estimated. Moving a verified point by hand drops it to Traced.

## Stage log

- **Stage 1 (Nov 2026):** app shell, four tabs, editable bag with gap ladder, settings, auto-save, JSON backup/restore, PWA install and offline support.
- **Stage 2 (Nov 2026):** South Head scorecards (Blue, White, Yellow); course-mapping screen on LINZ aerial photos with crosshair tracing, hole checklist against the card, GPS point capture, undo, GeoJSON export/import; saved data version 2.
- **Stage 3 (Nov 2026):** live GPS on the Caddie screen (Quick and Map views): front/middle/back, accuracy badge, hazards with reach and carry along your line, out-of-bounds clearance, tap-to-measure, set-position-by-hand fallback, rangefinder cross-check, hole-switch suggestion, keep-screen-on, offline course photos.
- **Hazard matching (Nov 2026):** hazards and out-of-bounds lines count for every hole they sit near, worked out from where they are, so a hazard shared by two holes only needs tracing once.
- **Stage 4 (Nov 2026):** club advice on the Caddie screen. Each club in your bag is tried along a fan of aim lines with a few hundred simulated shots using your carry, spread and usual miss; outcomes are scored by strokes to finish plus extra weight for penalties. Safe (penalty chance kept at 5% or under where possible), Normal and Aggressive; the choice is remembered. Shows club, aim, carry and finish, chance of the green and of a penalty, the reasons, an alternative and a confidence level with why. The Map view draws the aim line and landing zone and compares all three strategies. Uses your rangefinder reading when typed in, says "part swing" inside your shortest club, and gives distance-only advice when there's no position.
- **After Stage 4 (Nov 2026):**
  - Rangefinder readings sit above the advice and clear when you walk on.
  - Driver is only suggested from the tee.
  - Lie buttons (surface and slope) and a hard-swing option.
  - Slope from LINZ ground heights: plays-like distance, roll on slopes, and pre-filled slope buttons. Saved for offline with the photos.
  - Wedge chart (part swings) in My Bag.
  - Caddie chat (no AI, works offline): what club, why not a club, a club swung hard, safe miss, what it takes to carry a hazard, lay up or go (two-shot simulation), and telling it your lie.
- **Wind (Nov 2026):** wind buttons (into, helping, left to right, right to left; calm to strong). You set them once for the shot you're on; the app keeps the compass direction, so the wind follows you round every hole. Expires after 4 hours. The chat understands "into the wind" and similar.
- **Stage 5a, scoring (Nov 2026):** start a round on your tees; for each hole enter score, putts and penalty strokes, plus the tee shot (fairway, missed left or missed right) on par 4s and 5s. Greens in regulation are worked out. Running total against par, a scorecard grid, finishing and reopening rounds, past rounds, and deleting. The Caddie screen shows the round with a "Score hole" shortcut. Saved data is now version 3 (adds rounds); older data and backups upgrade automatically.
- **Stage 5b, shot logging (Nov 2026):** a Shots panel on the Caddie screen during a round. Standing over the ball, tap "Hitting (the caddie's club)" or pick another club: one tap logs the shot from where you're standing, and the last shot on the hole finishes there. Near or on the green, mark where your last shot finished. Undo last. No GPS fix still logs the club, with no distance. On the Round tab, tap a shot to change its club, mark it as a penalty or mis-hit, or delete it. Finished rounds get a summary: putts, 3-putts, fairways (with left/right misses), greens, penalties, average to par on par 3s, 4s and 5s, and a club table (shots, average and longest). Distances run to where the ball finished, so they include roll; penalties, mis-hits and rough GPS are left out. Saved data is now version 4 (adds shots); older data and backups upgrade automatically.
- **Cleaner Caddie screen (Nov 2026):** everything for the shot fits on one screen: distances (middle big, front and back beside it), a short club card (club, aim, odds) that opens the full reasons, Safe/Normal/Aggressive and the chat; Lie, Wind and Flag buttons that open a short panel from the bottom so the call stays in view as you change them; one row for shots and scoring; one-line hazards. Keep-screen-on and the course map sit below.
- **Stage 6, stats (Dec 2026):** the Stats tab shows scoring per 18, fairways, greens, putts, par 3/4/5 averages, a round-by-round chart, where shots go (getting to the green, putting, penalties: these always add up to your score against par) and your costliest holes. Club distances are learned from logged shots: totals and left/right misses only, after 5 good shots, leaving out part swings and duffs, and nothing in the bag changes until you tap Use. If a club's total is shorter than its carry, the caddie plays to the total. The chat answers "how did I go", "what cost me shots", "my worst holes" and "how far do I hit my 7 iron". Shots now remember where the caddie had you aiming (optional, so the saved-data version is unchanged).
- **Fixes with Stage 6 (Dec 2026):** one bad saved value no longer resets the app: the good data is kept and only the bad bit dropped. Handicaps outside the allowed range are refused. A storage failure on opening can't lead to the starter bag overwriting your data. Changes save straight away when the app is hidden. After unlocking, an old GPS reading isn't treated as current, and a shot logged in that moment gets its position when the GPS catches up. "Wind is still strong" isn't read as calm. Finishing a round opens its summary. A round left open from another day is pointed out. Advice wording follows the units setting.
