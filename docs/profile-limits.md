# Profile limits per account

The captain's ask: "make it possible for me to invite profiles/or edit a profiles capability. If i
want my tester to be able to only create 3 profiles or 5 profiles before not being allowed to. If
the users reach their max profiles we disable the add button while also making sure they cant just
edit a profile to then start a new run with that profile even though its a diff name last name or
even ssn etc."

A profile limit counts **people**, not profile folders: the backend never sees a profile, only a
fingerprint of who it is (aws-architecture.md, "Licensing and sharing", measure 7). The server is
the only authority; the app shows what it answered and refuses nothing on its own word.

## Where the limit lives

- **The account's `ENTITLEMENTS` item** (`USER#<sub>`, `ENTITLEMENTS`): `maxProfiles` and
  `maxDevices`, each a whole number or null (no limit), over the plan's (`PLAN#<plan>`, the code's
  `PLAN_DEFAULTS`) or a tester's own (`TESTER_ENTITLEMENTS`: 2 people, 2 computers). A field
  missing is the plan's. Read with the rest of the account at every request (`limitsOf`), so a
  change counts at the account's next request. The owner's own account has no limits.
- **The count** is the account's `activeProfiles`: its `PROFILE#` claims, one a person, on every
  computer of the account. A new person is claimed in one transaction with `activeProfiles <
  maxProfiles` as its condition, so two computers can't both take the last place.

## How the owner sets it

- **Admin, Testers and Business**: the invite forms have **Profiles** and **Computers**, each
  **Plan default** or a number, written with the invitation in the same transaction.
- **Any account later**, testers, Business and customers on a plan alike: each row of the Testers,
  Business and Customers panels has **Limits**, the same two fields, saved by
  `POST /admin/accounts/{userId}/limits`. **Plan default** removes that override. The owner's
  account alone may (`ownerRoute`), and each change is an `AUDIT` record (`limits.set`).
- **Lowering a limit below what the account has** keeps every person and computer it has usable,
  but no new one until it is under the limit again. The panel says so beside the fields ("It has 4
  people now: they all keep working, but it can't add another until it has fewer than 3."), and the
  row says "Profiles 4 of 3" in the warning colour.
- Both routes run in existing functions (the claim's, the testers' `DELETE`'s): the stack is near
  CloudFormation's 500 resources (aws-architecture.md, "Profile limits per account, as built").

## How the app shows it

- **"Profiles: 2 of 3"** on the profile card, wherever the account has a limit: the people the
  server counts (`GET /me` `profiles.used`, and every claim's answer), or this computer's saved
  profiles where they are more (saved offline).
- **At the limit** New blank profile, New copy and the editor's Add profile are disabled with the
  reason: "Your tester access covers 3 people, and all 3 are in use." ("Your plan covers..." for
  an account that isn't a tester's; "and 4 are in use" over a limit lowered below them). The main
  process refuses the same, whatever the window asks.
- The app asks `GET /me` again when the profile menu, or a blank profile's editor, opens (at most
  once a minute), so a limit the owner changed shows without a restart.

## How an edit is stopped from becoming a new person

**Who a profile is.** The app derives a fingerprint from the first and last name, date of birth
and SSN, normalized: case, spaces, accents, punctuation, a middle name or a suffix don't count.
Without the date of birth or SSN (both optional), the street and ZIP stand in for the missing part
(a *partial* identity). The address, email, phone and every other field are not who the person is:
changing them is the same person. Another first name, last name, date of birth or SSN is another
fingerprint.

**Each save claims its person** (new). Saving a profile's details sends `POST /profiles/claim`
before the details are written, as every run already did. The server answers, for the profile's
new fingerprint:

1. **Same person**: claimed before, by this profile or another. Nothing counted.
2. **Completed**: a partial identity given more of its date of birth and SSN. Its claim moves.
3. **Corrected**: one of the name, the date of birth and the SSN changed, the other two the same
   (a typo fixed), on the same profile. Its claim moves; 2 corrections in 30 days
   (`swapsPer30Days`), then it counts as another person. Before, only a name could be corrected;
   now a date of birth or SSN can too, as a save would otherwise make a typo a new person.
4. **Another person**: anything else (a new name and SSN, two of the three changed, a partial
   identity's name or address changed). It takes one of the account's places, or at the limit it
   is refused (`409 profile_limit_reached`), and **the editor doesn't save**: "These details are a
   different person, and your tester access covers 3 people, all in use. They weren't saved:
   change the name, date of birth or SSN back."

**A run is refused by the server too.** Every run (`POST /runs`) and trial sign-up
(`POST /trial/signups`) carries the person's fingerprint, and a person the account didn't claim
is `409 profile_not_claimed` on every plan: a profile edited offline, or by a changed app, still
can't run past the limit. Where a run is refused, the Account card's **Replace this person** (a
person swap, 2 in 30 days, giving up a person) stays as it was; the editor doesn't offer it.

## Removed and renamed profiles, other computers, reinstalls

- **A claim is a draft until its person runs** (new): a save's claim is marked `draft`; the
  person's first claim for a run, `POST /runs` or `POST /trial/signups` clears it.
- **Removing a profile** gives back its draft claims (`POST /profiles/release`): a person saved
  but never run frees its place. A person that ran stays counted when its profile is removed,
  so removing and adding again can't go through people; only a person swap gives one up. Where
  another profile here is the same person, that profile takes the claim first, so it keeps it.
- **Renaming** a profile changes nothing: its claims go by its code, made from its id.
- **Other computers**: the count is the account's. The same person on two computers is one claim;
  different people on two computers share the same limit. Each computer's profile codes are its
  own (`run-key.json`), so only the computer that saved a draft can release it.
- **A reinstall** keeping `userData` keeps the codes. A new install, or profiles restored from a
  backup or a move file, has new codes: their people are claimed again as the same people at
  their next save or run, nothing counted; drafts under the old codes stay counted.

## What doesn't change

Swaps stay as built (2 in 30 days by default, the admin script's `--swaps-per-30-days`, `0` for
none). A changed app can still send a made-up fingerprint, and the offline day still runs a Pro
account's sites unasked: this holds back ordinary sharing, as measure 7 always said.
