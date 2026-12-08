# Main Slate Sweat

Live sweat for DraftKings NFL Classic (main slate) contests: type your DraftKings username and drop each contest's
standings .zip. Contest fee and payouts, the players, the lines and live ESPN box scores for every game load on their own.
Final games count at their actual points, games in progress are simulated play by play from the current down and
score, games not started are simulated in full, and every contest is re-ranked against its full field after each pull.

Live page: https://horsebot9000.github.io/nfl-sweat-station/
Single-game contests: Showdown Sweat, https://horsebot9000.github.io/showdownsweat/

## How it works
- Contest number comes from the standings file name (`contest-standings-<id>.zip`) or a pasted contest link.
- Name, fee and payout table: DraftKings' public contest API, loaded as JSONP from the visitor's browser.
- Players: DraftKings' public draft group, rebuilt into the classic DKSalaries.csv format.
- DraftKings shows players in games that have not kicked off as LOCKED. Everyone else's hidden slots are filled from
  those games by projected ownership under the cap. Drop a fresh standings download after each kickoff window,
  or drop your DKEntries file too so your own lineups are exact.

The page is `index.html` (self-contained; GitHub Pages serves it). Everything else rebuilds it.

## Weekly refresh
`.github/workflows/refresh.yml` runs every Tuesday at 7 AM Eastern (Wednesday backup) and on any code change:
downloads nflverse data, refits the model, rebuilds the page and commits the new `index.html`.
Run it by hand from Actions > Refresh model > Run workflow.

Local run: `python refresh.py` builds `output/classic-sweat.html` (plus Showdown Sweat and both Sim Labs).
