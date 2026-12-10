# ⚽ FIFA Nights

A static website for our FIFA tournaments: standings, hall of fame, player profiles, head-to-head and a countdown to the next night. Data lives in Excel files; GitHub Pages hosts it for free.

## Adding a new tournament (the everyday job)

1. Create an Excel file in the `data/` folder named exactly like:
   `Fifa Tournement 4 (March 2027).xlsx`  → number **4**, month **March 2027**
2. Put one match per row in the **first column** of the first sheet, as `Home HomeGoals AwayGoals Away`:
   ```
   Murat 3 1 Salman
   Arian 2 2 Mehdi
   ```
   (Names must be spelled identically everywhere. A single word per name, no spaces.)
3. New player? Add `public/avatars/<Name>.png` (case-sensitive, square, ~512px). Without it, initials are shown.
4. Update `data/next-night.json` with the date of the next night (`"2026-12-12T13:00:00+01:00"`, +01:00 winter / +02:00 summer in Norway).
5. Commit and push. On GitHub's website: **Add file → Upload files** in `data/` works from a phone. The site rebuilds in about a minute.

If a row can't be read, or two tournaments use the same number, the build fails and the Actions log says which file and row.

## Tournament types

- **Round-robin** (tournaments 1-3): one league, every player plays every other (home and away). Excel file without a `format:` row.
- **Phases** (tournament 4): two groups, then phases where the top 2 of each group go to the next phase's group A and the rest to B. The number of phases is a choice (1-5, usually 3). Excel file starting with `format: phases`.

In `/admin` (Setup tab) you pick the type when creating a tournament: for phases the groups and the number of phases, for round-robin the players and whether each pair plays once or home and away.

## Phased tournament (8 players, groups and phases)

Same file naming, but the sheet starts with `format: phases` and uses header rows. Leave the `format:` row out and you get the normal league above (old tournaments are untouched).

```
format: phases
phases: 3                                  (optional, 1-5, default 3)
# Phase 1 | Group A | Amir, Arian, Ozan, Salman
# Phase 1 | Group B | Ito, Mehdi, Mehran, Murat
Amir 2 1 Arian
...
# Phase 2 | Group A
...
# Phase 2 | Group B
...
# Phase 3 | Group A
# Phase 3 | Group B
```

- Upload the file with just the two `# Phase 1` rows when the groups are drawn: the site shows the whole skeleton (the groups, all fixtures, and empty Phase 2 / Phase 3 groups with "-" placeholders) and a LIVE badge.
- Add each result as a row under the right header, in any order (a pair is matched to its fixture). Re-upload after every match.
- Every phase has Group A and Group B. Phase 2 and 3 players are worked out from the results: Group A = top 2 of each group of the previous phase, Group B = the other four. They fill in once the previous phase is fully played. You may write the names after the header too; the build fails if they disagree with the results. (Older files that say `Gold` / `Silver` still work.)
- Each group is a single round robin (6 matches), 12 matches per phase (36 for 3 phases). The final table sums all of them.
- A tournament is "live" until all 36 matches are in. While live it stays out of medals, trophies and the all-time table; the moment the last match is in, it counts like any other tournament.
- While a tournament is live, open pages check every 30 s and offer a "New results available" button after you publish.
### Optional timetable and stations

Add any of these rows right under `format: phases` (before the first `# Phase` row). All are optional.

```
format: phases
start: 13:00                      time of the first game
game: 8                           minutes of play per game (e.g. 2 halves of 4)
changeover: 7                     minutes after each game to change squad / move rooms (optional)
break: 60                         minutes of rest between phases
stations: Living room, Office     your consoles
pairing: mixed                    mixed (default) or group, see below
always: Amir = Living room        this player's games are always on that station
```

- With `start` + `game`, every match gets a time ("13:00 to 13:08"), and each phase shows its time span. A new slot starts every `game` + `changeover` minutes, and the next phase starts after the last changeover plus `break`. Phases that are not decided yet still show their times.
- With `stations` (two rooms), `pairing` decides who plays at the same time:
  - **`mixed`** (default): one match of group A next to one match of group B, in different rooms. Only the **last round of each group** is played together (both of its matches at once, so nobody can play to the other result). Per phase: slots 1-4 are A+B, slot 5 is A's last two matches, slot 6 is B's last two.
  - **`group`**: both matches of the same group round are played together, and the groups alternate (A1, B1, A1, B1 ...).
  - Without `stations`, match 1 of group A is played next to match 1 of group B.
- `always:` pins players to a station (`Amir = Living room; Ozan = Office` for several). Everyone else takes whatever station is free. If a phase is not decided yet, the station is left open until it is.
- The room shows as a picture next to its name. The picture is `public/rooms/<station name in lowercase, spaces as dashes>.webp`, e.g. `living-room.webp`, `office.webp`: a transparent WebP (or PNG converted to WebP, about 360px wide). Do not save cut-out pictures as JPEG, the transparent area turns black. A station without a picture just shows its name.
- A mistake (bad time, unknown station, a name that is not in the tournament) fails the build with the row number. Two pinned players needing the same station at the same time only gives a warning.
- The timetable can also be set in the `/admin` page (see below). A timetable set there beats the rows in the Excel file.

### Running the night from `/admin`

- **Results** follow the timetable: each slot shows its time and room, the next unplayed slot is marked "Up next", and the two group tables update as you save scores.
- **Timetable** tab: start, minutes per game, changeover, rest between phases, rooms, and a room per player ("Amir always in the living room"), with a live preview. "Use the Excel timetable" removes the admin override.
- **Finish**: when all 36 matches are in, "Finish and download" downloads the Excel file (named like the files in `data/`), keeps an archived copy in the API and frees the live slot. Put the file in `data/` and commit it. Until then the site shows the archived copy, so nothing disappears; once the finished file is in `data/` it takes over.
- **Next tournament**: after finishing, the Groups tab creates the next one (number suggested). To abandon a tournament that is not finished, use "Discard these results and start a new tournament" on the Groups tab; it asks for confirmation and cannot be undone.
- The open admin tab is kept in the address (`#/admin?tab=timetable`), so a refresh keeps your place.
- Changing the worker (`worker/`) needs `npm run worker:deploy`. Deploy the worker first, then push the site.

- Sample files live in `data/_samples/` (ignored by the build): copy one into `data/` to try it.

## Run locally

```
npm install
npm run dev      # converts Excel -> JSON, starts http://localhost:5173
npm test         # checks the table logic
npm run build    # production build into dist/
```

## One-time GitHub Pages setup

1. Create a repository on GitHub and push this folder to the `main` branch.
2. Repo **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Push (or run the workflow from the **Actions** tab). The site appears at `https://<your-user>.github.io/<repo-name>/`.

## Rules used

- Win 3 points, draw 1, loss 0.
- Table order: points → goal difference → goals scored → head-to-head → name.
- All-time ranking uses **points per game** so missing tournaments doesn't penalise anyone.
- The first name in a row is *not* treated as "home" (the data isn't consistent), so there are no home/away stats.
