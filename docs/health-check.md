# Health check

Sites change their forms, and start showing bot checks, without notice. The health check finds
them before the next real run: every site runs once in test mode, and the sidebar's Health check
card lists those to fix or remove. The app reminds you, on the card and the overview, once no
full check has ended in 7 days.

## What it does

Run check on the Health check card, then Check in its confirmation. Every site, prequalifications
and sign-ups:

- runs once as a test run: filled from your saved profile, but with the address
  `test_app_cp123@gmail.com` (`HEALTH_EMAIL`), in fresh in-memory browser storage, in a hidden
  window. Nothing is submitted or created, Gmail isn't read, and the sites' outcomes in your list
  (the ledger) stay as they are;
- stops at its first hand-off (its emailed-code page, a bot check, a question) or its create
  button or final step: one load, and at most one code asked for;
- runs 3 at once, each started at least 15 s after the last, and waits a minute, doubling, after
  bot walls in a row. While it runs, no site or YOLO run starts. Stop ends it at once.

A platform that limits its codes (Shopify, see [Gmail codes](gmail-codes.md)) has as many of its
sites checked as it will send the test address codes; the rest are "Not checked this time" and go
first in the next check, so its sites are checked in turn.

## The outcomes

| Outcome | Means |
|---|---|
| Passed | Reached its emailed-code page, create button or final step, its form as before. |
| Form changed | Its fields differ from the last check's (new or gone, by their wording, over the pages both reached), or it stopped on a page with no questions it recognises. Check the site file. |
| Bot check | A CAPTCHA, a bot check, an Access Denied page, or the connection refused. One that keeps showing is a site to remove (docs/adding-a-site.md, rule 9). |
| Texted code | It asked for a code texted to a phone: a site to remove (rule 9). |
| Didn't reach it | Anything else that kept it from its step: a question the profile can't answer, a button not found, a page that didn't load, its time limit. |
| Not checked | Its platform won't send the test address another code yet. |

A site that passed or changed keeps its form for the next check to compare with, so a change is
flagged once. The check, its outcomes and those forms (field wordings only, no values) are in
`health-check.json` in the app's userData folder, one for every profile.

## From the command line

```
node build.mjs
npx electron . --isolated --health-check [<id>,<id>...] [--parallel <1-3>] [--shots <dir>]
```

It clicks Run check and the confirmation as a user would, prints a `HEALTH <id> <outcome>:
<reason>` line per site and a `HEALTH SUMMARY` line, and with `--shots` saves the card. A check of
named sites doesn't count for the reminder. Wrap live runs in the shared slots
(`electron-slot.sh`) like any test run.
