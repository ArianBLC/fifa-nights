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

## Phased tournament (8 players, three phases)

Same file naming, but the sheet starts with `format: phases` and uses header rows. Leave the `format:` row out and you get the normal league above (old tournaments are untouched).

```
format: phases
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
- Each group is a single round robin (6 matches), 36 matches in total. The final table sums all of them.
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
always: Amir = Living room        this player's games are always on that station
```

- With `start` + `game`, every match gets a time ("13:00 to 13:08"), and each phase shows its time span. A new slot starts every `game` + `changeover` minutes, and the next phase starts after the last changeover plus `break`. Phases that are not decided yet still show their times.
- With `stations`, the matches played together are the **two matches of the same group round** (they never share a player). Groups alternate (A1, B1, A1, B1 ...), so nobody plays twice in a row. Without `stations`, match 1 of group A is played next to match 1 of group B, as before.
- `always:` pins players to a station (`Amir = Living room; Ozan = Office` for several). Everyone else takes whatever station is free. If a phase is not decided yet, the station is left open until it is.
- The room shows as a picture next to its name. The picture is `public/rooms/<station name in lowercase, spaces as dashes>.webp`, e.g. `living-room.webp`, `office.webp`: a transparent WebP (or PNG converted to WebP, about 360px wide). Do not save cut-out pictures as JPEG, the transparent area turns black. A station without a picture just shows its name.
- A mistake (bad time, unknown station, a name that is not in the tournament) fails the build with the row number. Two pinned players needing the same station at the same time only gives a warning.
- Not supported yet when results are entered through the `/admin` page: that path has no timetable.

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
