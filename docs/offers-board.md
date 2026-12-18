# The Offers board

After prequalifications run, the board shows every prequalification once for the profile in use:
where the site pre-approved the user or showed offers, on what terms, when it was checked, and
what changed since the check before. It opens from the **Offers** button under the
Prequalification tab, in the overview's place (`src/renderer/offers.ts`).

## What is captured

A YOLO run submits a prequalification where its final page says the check is a soft pull, then
reads the page the site shows next (`submitPrequal` in `src/main/adapters/stepFiller.ts`). Where
that page shows an offer (approved, or offers shown), `src/main/adapters/offerTerms.ts` also reads
what it says about the offer, a sentence at a time:

- the product's name,
- a credit limit or loan amount,
- an APR or interest rate (a number, a range, "up to" or "as low as"),
- an annual fee,
- the day the offer ends, or for how many days it is good.

Each is kept only where a sentence states it, with that sentence beside it. A sentence that names
a term without one clear value (two fees, an introductory rate beside the regular one, "$5K")
keeps its words and no value: the board never shows a number the page didn't state. A page of
several offers keeps up to four stated values of a term, in the page's order.

The page's text is read with the profile's values redacted already (`redact.ts`), so a figure
that is one of them (the income typed, written back as a limit) is never kept.

## Where it is kept

With the site's record in the site ledger (`SiteRecord.offer`, `src/shared/offers.ts`), sealed on
the computer as every run result is. The last check stays across the site's later runs that submit
nothing, and a newer check keeps the one it replaces as `previous`, which is what the board
compares: **New offer**, **Better terms** (a higher limit or amount, a lower APR, a lower annual
fee), **Terms changed** (anything worse, or better and worse at once) and **No longer offered**.
The board says what changed, never which offer to take.

Backup and the move file carry the ledger whole, so they carry the checks with no change of
format; a sync keeps the later check of a site run on two computers (`mergeRecord`).

Nothing new is sent to the backend. A site's outcome (`siteOutcomes.ts`) is still its kind, its
category and a scrubbed reason; `test/offers.test.ts` checks that a record's offer never goes with
it, and that the phone is told a result as before.

## The board

- Groups, in order: **Pre-approved and offers**, **No offer**, **Needs you**, **Not checked yet**
  (never run, failed, stopped, left out, or submitted by the user, whose result the app didn't
  read). A site with an offer stays in the first group, with the day of that check, whatever a
  later run did.
- A filter box, a chip per group and one for the sites that changed, and a sort menu (name, last
  check, highest limit or amount, lowest APR, lowest annual fee). Sorting is within each group.
- **Open site** opens the site's own prequalification page (its file's start page, never a link a
  page names) in the user's browser. The app fills and applies for nothing from the board:
  applying is the user's own step on the site.
