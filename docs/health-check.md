# Health check

Sites change their forms, and start showing bot checks, without notice. The health check finds
them before the next real run: every site runs once in test mode, and the sidebar's Health check
card lists those to fix or remove. Its pill says Due once no full check has ended in 7 days.

## Who sees it

The owner's account and testers' alone, as the backend says (`PlanView.role`, "owner" or
"tester", while the account is let in). For them the card stays out of sight until
**Cmd+Shift+H** on a Mac, **Ctrl+Shift+H** elsewhere, which shows it and hides it again. A
customer's app shows nothing of it: no card, no reminder on the overview, and the shortcut does
nothing. Main starts a check for the owner and testers alone (`healthOffered`), whatever the
sidebar asks, and tells the sidebar again as the account changes. Command-line runs
(`--health-check`, `--snapshot`) are the operator's tooling and drive the card as before.

## What it does

Run check on the Health check card, then Check in its confirmation. Every site, prequalifications
and sign-ups:

- runs once as a test run, in fresh in-memory browser storage, in a hidden window. Nothing is
  submitted or created, Gmail isn't read, and the sites' outcomes in your list (the ledger) stay
  as they are. What it fills in depends on the build:
  - **A customer's build** fills in the customer's own saved profile, and no request of the site's
    window may carry its email, phone or SSN (`healthProfile`, `RequestFilter.withhold`): the first
    that would is cancelled, never sent, and the site's check ends there as passed ("It filled up to
    the step that sends your details, and stopped there"). So no site creates, submits, or emails or
    texts the customer a code. A value is withheld whole: a page that sends each keystroke has sent
    the characters typed before the last.
  - **The owner's internal build** fills in the saved profile but the test address
    `test_app_cp123@gmail.com` (`HEALTH_EMAIL`, from `scripts/catalog.mjs`), which takes the codes.
    A customer's build carries no such address: `build.mjs` defines it for the internal build alone.
- stops at its first hand-off (in the owner's build, its emailed-code page; a bot check, a
  question) or its create button or final step: one load, and in the owner's build at most one
  code asked for;
- runs 3 at once, each started at least 15 s after the last, and waits a minute, doubling, after
  bot walls in a row. While it runs, no site or YOLO run starts. Stop ends it at once.

In the owner's build, a platform that limits its codes (Shopify, see [Gmail codes](gmail-codes.md)) has as many of its
sites checked as it will send the test address codes; the rest are "Not checked this time" and go
first in the next check, so its sites are checked in turn.

## The outcomes

| Outcome | Means |
|---|---|
| Passed | Reached its emailed-code page, create button or final step (in a customer's build, or the step that sends their details), its form as before. |
| Form changed | Its fields differ from the last check's (new or gone, by their wording, over the pages both reached), or it stopped on a page with no questions it recognises. Check the site file. |
| Bot check | A CAPTCHA, a bot check, an Access Denied page, or the connection refused. One that keeps showing is a site to remove (docs/adding-a-site.md, rule 9). |
| Texted code | It asked for a code texted to a phone: a site to remove (rule 9). |
| Didn't reach it | Anything else that kept it from its step: a question the profile can't answer, a button not found, a page that didn't load, its time limit. |
| Not checked | Its platform won't send the test address another code yet (the owner's build). |

A site that passed or changed keeps its form for the next check to compare with, so a change is
flagged once. The check, its outcomes and those forms (field wordings only, no values) are in
`health-check.bin` in the app's userData folder, one for every profile, encrypted with the
computer's key as the profiles are.

## From the command line

```
node build.mjs
npx electron . --isolated --health-check [<id>,<id>...] [--parallel <1-3>] [--shots <dir>]
```

It shows the card by its shortcut and clicks Run check and the confirmation as a user would, prints a `HEALTH <id> <outcome>:
<reason>` line per site and a `HEALTH SUMMARY` line, and with `--shots` saves the card. A check of
named sites doesn't count for the reminder. Wrap live runs in the shared slots
(`electron-slot.sh`) like any test run.
