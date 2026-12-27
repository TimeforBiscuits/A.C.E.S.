# A.C.E.S. — Advanced Combat Engagement System

A campaign tracker for **BattleTech: Aces** (with Alpha Strike). It keeps a mercenary company's
history from campaign to campaign: its 'Mechbay, Named Pilots (SP, Skill, Edge, Edge abilities,
awards), every sortie's After-Action Review, and the warchest.

Built for a **13" iPad Pro (2024)** in landscape or portrait, and works on desktop/laptop browsers.
It shares Targeting Solution's look and sound: the same housing, LCD colour schemes,
chunky keys, hazard-striped guards and synthesized "analogue" sound effects.

## Structure

| Page | What it does |
|---|---|
| **MAIN** | Pick a mercenary company, register a new one, or **DELETE** one (a company with campaigns asks you to type its name to confirm). |
| **CAMPAIGNS** | The company's campaigns: the active one first, then completed ones, newest first. Rename the company, set a motto, upload an emblem, start a new campaign. |
| **CAMPAIGN** | HQ panel (emblem, warchest, force PV, pilots, W/L record, field-PV modifier, unallocated SP alert) and the **COMPLETE CAMPAIGN** button, plus four tabs: |
| ↳ **Sortie Log** | The main page. One After-Action Review per sortie, the Campaign Log sheet (earnings ▶ pilots ▶ purchases ▶ warchest) and a transaction list. |
| ↳ **'Mechbay** | Force roster. Add units (Master Unit List lookup or manual entry), buy (PV × 40 SP), sell (PV × 20 SP), and see the memorial. |
| ↳ **Pilot Roster** | Named Pilot cards. Allocate SP with ▲▼ keys (10 SP per press, hold to repeat), choose Edge abilities, see awards and the service record. Choose a portrait, or shuffle. |
| ↳ **Campaign Stats** | Totals for this campaign, enemy and friendly losses by type, earnings per sortie, pilot and unit leaderboards, and cumulative stats for the company once it has more than one campaign. |

## The After-Action Review

1. **Sortie:** number, name, date, objectives, outcome, keywords gained.
2. **Battle report:** free-text narrative.
3. **Force deployed & damage:** tick the units that were fielded and set each one's condition after the sortie (undamaged / armor / structure-crits / crippled / destroyed-salvaged / **truly destroyed**). A truly destroyed unit leaves the 'Mechbay. You also set the crew status for units without a Named Pilot.
4. **Named Pilot reports:** whether the pilot was **DEPLOYED** or sat out, the unit they piloted, kills by type ('Mech, vehicle, BA, infantry, emplacement, other; each type has its own framed ▲ / count / ▼ counter), unit destroyed, wounded (ejection injury), KIA, SP earned, and MVP.
5. **Accounting:** works like the printed Sortie Log. Rearming (20 SP per fielded non-ENE unit), personnel (100 SP per wounded/killed crew), and repairs (Size × 100/60/40/20, with non-'Mechs counted at half Size) are worked out from section 3. Objectives, difficulty %, Reconnaissance, Waypoints and anything extra are typed in.
6. **Pilot SP share:** enter the outcome's max SP per pilot and press **DISTRIBUTE SP**. Deployed pilots get the full share, pilots who sat out get half, KIA pilots get nothing. If earnings fall short the SP is split evenly, and with no earnings no SP is paid.

**LOG SORTIE** checks the form first. Anything missing is listed and outlined in the display's alert colour (red on most schemes) until you fill it in. A logged AAR can be unlocked with **EDIT AAR** and then re-logged. Warchest, pilot SP and unit losses are always recalculated from the logged AARs, so a correction carries through to everything after it.

## Campaign to campaign

- **COMPLETE CAMPAIGN** lists anything unfinished first: draft AARs, unallocated SP, Edge abilities not yet chosen, units missing PV or Size, fewer than 2 pilots. Locking freezes the campaign as of its last logged sortie.
- When you start a new campaign, A.C.E.S. offers to **load the force** from the previous one. Surviving units come across, and so do living pilots with their SP, allocations (locked in), abilities and awards. The warchest is topped up to 400 SP if it's lower (Rulebook p. 29).
- On a brand-new force, the 'Mechbay shows force-creation progress (400 PV, at least 8 units, chassis limits). It also shows what any unspent PV is worth in SP.
- A completed campaign gets a **PDF REPORT** key (HQ panel, and the FINAL banner on Campaign Stats). It saves `ACES_<Company>_<Campaign>_Report_<date>_<time>.pdf`: a cover with the campaign summary, destruction tally and campaign log; every mission AAR (objectives, narrative, force deployed, pilot performance, accounts); the unit service record; and each pilot's notable achievements with portrait, awards and a memorial. It's generated on the device, so it works offline.
- Career stats and auto-awards (MVP, Purple Heart, Ace for 5+ kills, Campaign Veteran) follow a pilot across campaigns.
- The field-PV modifier combines difficulty with the veteran-pilot penalty from total pilot SP (p. 29).

## Look

The default is the gray housing with the black-on-green display; **CFG** switches housing and display colours. Nothing blinks except brief feedback: incomplete items (unallocated SP, missing AAR fields, abilities to choose, drafts) turn the display's alert colour instead.

## Data safety

- Everything is saved automatically to the browser's IndexedDB, with a localStorage mirror, and the app asks the browser for persistent storage.
- **Clearing website data deletes it.** Use **DATA ▶ SAVE CAMPAIGN FILE**, which saves `ACES_<Company>_<Campaign>_<date>_<time>.json`, or **SAVE FULL BACKUP**. **DATA ▶ LOAD FILE** restores either kind. The LED in the top bar turns amber when there are changes that aren't backed up yet.
- On iPad, saved files go to **Files ▶ Downloads**. Keep a copy in iCloud Drive.

## Master Unit List

The **QUERY MUL** button asks masterunitlist.battletech.com for PV, Size, type, ENE and stats. That only works if the MUL lets browsers on other sites read its data, and if it doesn't, the app says so. Either way, **OPEN MUL ↗** opens the search in a new tab, so you can copy the PV and Size into the form. Every unit you enter is remembered, and typing it again later fills in its data.

## Running it

It's a static web app with no build step and no dependencies.

```bash
npm start      # http://localhost:8080
npm test       # rules tests (incl. the rulebook's After-Sortie example: 1800 − 940 = 860 SP)
```

To install it on the iPad, host the folder over HTTPS (for example GitHub Pages: Settings ▶ Pages ▶ deploy from the branch). Open it in Safari and choose **Share ▶ Add to Home Screen**. It then runs full-screen and works offline through the service worker. The fonts (Silkscreen and VT323, both SIL OFL) are bundled in `fonts/`.

## Files

```
index.html, css/style.css, sw.js, manifest.webmanifest
js/rules.js      pure rules engine (thresholds, accounting, derivation, validation)
js/pdf.js        dependency-free PDF writer for the campaign report
js/store.js      persistence, carry-forward, backup files
js/app.js        router, top bar, DATA / CFG panels, input binding
js/views/*.js    main, company, campaign (HQ), sortie (log + AAR), mechbay, pilots, stats
js/audio.js      Targeting Solution's synth sounds + a few additions
assets/portraits 320px thumbnails generated from "A.C.E.S. assets/pilot portraits"
tests/           node --test
```
