# UI review: a simpler sidebar, one visual system, and an Admin view that grows

The app was reviewed as a user sees it, every screen and state shot in Light and Dark by
`electron . --use-mock-keychain --snapshot <dir>` (and `--fixture-sites 1500` for the list at
scale), the internal build against dev. The before and after sets are kept outside the repo, in
firstmate's `data/pq-ui-polish/before` and `after` (decisions 12 and 13: `data/pq-ui-pass2`); the shot
names below are the snapshot's.

Every open question was decided here; nothing in the backend, the API, billing, sessions, devices
or the site recipes changed, and no feature went.

| # | Problem | Decision | Shots |
|---|---|---|---|
| 1 | The sidebar stacked Account, Testers, Profile, Gmail codes and Health check over Sites, so at the default window the list started below the fold: the daily task took a scroll every time. | The sidebar goes in the order it is used: Account, Profile, **Sites**, Needs you, YOLO, then Gmail codes and Health check (set up once, run weekly; the overview still reminds), then Activity. | `1-initial`, `8-light-badges` |
| 2 | The owner's Testers card was squeezed into the 360 px sidebar: the invite stacked field over field, long addresses were cut, the list pushed every card below it down, and there was no room for the admin tools to come. | An **Admin view** in the stage, in the overview's place: a nav of areas (Testers first) beside the chosen area's panel; on the narrowest window the nav goes over the panel as a row. The sidebar's **Admin** button opens and closes it, and shows only while `GET /me` says the account is the owner's, as the card did; the backend still checks every request. Opening it hides a finished site's page as Close does; while a run holds the panel the button waits, saying so. | `8-*-admin-testers-*` |
| 3 | The testers list read the same for every state ("Invited · through Nov 30"), and had no loading or retry. | The invite on one row (Email, Last day, Invite tester). Testers grouped **With access** and **Access ended**, each with a pill (Invited, Pro, Ended, Cancelled) and its access in words. "Loading testers…", "No testers yet. Invite someone above…", and an unreachable server with **Try again**. | `8-*-admin-testers-loading`, `-empty`, `-offline` |
| 4 | The Sites heading carried a row of key hints (⌘F find, ↑↓ move, ↵ run) that the overview's footer repeats. | ⌘F shows inside the search box until something is typed; the box's tooltip and the overview's footer keep every hint. | `8-light-badges` |
| 5 | A search or chip that matched nothing said "No sites match." with no way back. | It names the search ("No sites match “zzzz”."), and **Show all sites** clears every filter. | `8-*-sites-no-match` |
| 6 | Activity began "Nothing yet." | "Nothing yet. What each run does is listed here as it goes." | `1-initial` |
| 7 | A run waiting on the user showed five buttons over the panel, Reload as loud as Continue. | Reload becomes a quiet **Reload page** link; Continue stays the one primary button. | `08-run-waiting-*` (scale set) |
| 8 | No shared scale: font sizes from 10 to 20 px with 10.5 and 11.5 between, radii from 4 to 14 px chosen per rule, fields rounder than the buttons beside them. | Tokens at the top of `styles.css`, used by every rule: a type scale (`--text-2xs` to `--text-hero`), spacing (`--space-1` to `--space-10`, `--card-padding`), radii by role (controls 7 px, boxes inside a card 8 px, cards 10 px, dialogs 14 px), and two control heights (30 and 24 px). 10.5 px went to 11, 11.5 px to 12, and fields take the buttons' radius. | all |
| 9 | "YOLO" may puzzle a new user. | Kept: it is the product's name for running a section's sites one after another, its tooltip says so, and its confirmation says exactly what each run does. | `8-*-yolo-confirm` |
| 10 | A YOLO run of no sites showed an "All 0 sites" fold. | Hidden. | `8-*-yolo-badges` |
| 11 | One session at a time (#26) adds a screen over the window when another computer has the account. | It uses the same tokens: the dialog's radius, its type and its buttons. | `8-*-session-*` |
| 12 | The trial's panel (and each panel with no plan) ended in a four-line sentence listing both plans' prices, above two bare "Get Starter" and "Get Pro" buttons. | The sentence goes; each plan's button says its price and how many computers it covers ("Starter · $39.99/mo · 1 computer", "Pro · $59.95/mo · 2 computers"), a full-width row each so they never wrap, Pro the primary one. The full terms ("$39.99 a month for 1 computer and 1 person") are the button's tooltip and accessible name. The words stay `src/shared/plan.ts`'s. | `8-*-account-status-trial`, `-trial-ended`, `-trial-used`, `-unidentified`, `-subscription-ended`, `8-*-account-tester-ended` |
| 13 | The health check's confirmation was one paragraph of nine lines. | The question in bold, then a short list: how each site loads and where it stops, how many run at once and how long it takes, Shopify's limit. The promise that nothing is submitted stays bold under it. | `8-*-health-confirm` |
| 14 | OneProfile Pro and OneProfile Run took Starter's and Pro's place, and "OneProfile Run · $9.99 per run · any number of profiles" is too long for one row at the sidebar's width (it wrapped mid-phrase, or pushed the panel past the card's edge). | Each plan's button shows the same words as its name over its terms ("OneProfile Run" over "$9.99 per run · any number of profiles"), Pro the primary one; the whole label with its full terms stays the tooltip and accessible name. Under them, one muted line says what a run is ("One run is one YOLO pass over all sections for one profile, or one site run alone. Running its sites again within 24 hours is included."). A paid plan's line keeps Manage, with a quiet **Switch to Run** or **Switch to Pro** link under it; Run's line says when it bills, and under it its runs this month and what they come to ("2 runs this month · $19.98 so far"), as does its cancelled panel. At Run's computer limit the panel's **Switch to Pro** is the one offered. | `8-*-account-status-trial`, `-active`, `-active-run`, `-cancelled-run`, `8-*-account-device-limit-run` |

## Follow-ups, not built here

- More Admin panels (accounts, plans, the site catalog, health across customers): each is one more
  entry in `initAdmin`'s list and a section in `#admin`.
