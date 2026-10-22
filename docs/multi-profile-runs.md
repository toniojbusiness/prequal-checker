# Several profiles at once, accounts that exist, and Mark all done

The captain's ask: "let's add the ability to run multiple profiles at a time. So if a device is
able to run 8 sign ups at once. They could run 4 on each profile at a time. Also instead of
profiles saying need you [...] some profiles say this email already exists [...] We can just mark
that account already exist [...] Also there should be a button to mark all need you as complete
if we dont want to entertain them."

## 1. Several profiles in one YOLO run

**One run, one queue a profile.** A YOLO start names one or more profiles, each with its share of
Sites at once. Each profile's part is a YOLO run of its own (`YoloRun`), as a one-profile run is
today: its own queue (`yoloQueue.ts runQueue`), in its own profile (`profiles.ts withProfileId`,
the way the spool runner already runs several profiles' sites in one process), so its values,
Gmail, site ledger, code quotas, browser storage and YOLO history are its own, and its summary is
saved in its own folder. The runs of one start carry the same `group` (the start's time), so a
Continue takes them up together.

**What the queues share** (`QueueGroup`):

- The computer's Sites at once: the shares add up to no more than its limit (`MAX_PARALLEL`, 2 to
  8 from memory and cores). The default split is even (8 as 4 and 4, 7 as 4 and 3), each profile
  at least 1; each profile's share can be changed, and the others' choices stop at what is left.
- Never the same site twice at once, in any profile.
- The spacing between any two starts (`START_SPACING_MS`) and between two starts of one shared
  platform (`PLATFORM_SPACING_MS`): the sites see one computer. The queues ready to start take
  turns, the one that started least lately first, so a profile whose sites end at once can't take
  every start.
- Two sites that may get the same email never wait for one at once, where two profiles read the
  same inbox: the Gmail each has connected, else the address it fills in (`main.ts runInbox`).

**What stays each profile's own**, per its email where it is per email today: the code quotas and
new-account limits of a platform (`codeQuota.ts`), the bot-wall back-off, the end-of-run retry and
late-email sweep, and the Needs you it leaves.

**Who it is charged to.** Each profile's part is claimed (`POST /profiles/claim`, the profile
limits) and said to the backend (`POST /runs`) as its own run: a two-profile run is two OneProfile
Run charges, and each profile's free-trial sign-ups count as today. A start is checked for every
profile first; one that can't start refunds those already charged, and nothing starts.

**Where it shows.** The panel holds the profile in use's first site, when it is in the run; every
other site runs in a hidden window in its profile's storage. The YOLO card's progress counts every
part's sites, each running one named with its profile, and lists each profile of the run under it:
its sites ended of all over a meter, its share, those that need it or failed; once ended, how it
left them. Stop and Go on now act on every profile's part. After a restart, or on another tab, the
card puts the run together again from each profile's saved run of the same start.

**Where it starts.** The YOLO confirmation's Profiles row (with several saved), each ticked
profile's sites counted for it and its share beside it; a scheduled run's "Run the profiles at the
same time, sharing Sites at once" (its profiles' passes of a section run together, the shares split
evenly, each profile's inbox cleanup after); the phone app's start, with profiles as boxes and one
Sites at once split between them, where the computer says it can (`StateMessage.together`; an
older one starts the first profile alone). A Continue takes up the profiles of the same start.

## 2. Account already exists

A sign-up whose site says this email or this person already has an account ends **done**, as
"Account already exists" (the ledger's `account: "existing"`), counted with the accounts, never
under Needs you or failed:

- The shared step filler (`stepFiller.ts`) reads more of the sites' wordings, from real runs
  (EnergySage's `User with email ... already exists`, Schiller's `We already have an account on
  file for that email address`, Intimina's `THE EMAIL ADDRESS ... IS ALREADY TAKEN`, a cinema's
  `Cell Phone is already associated to an account`), and exports the test (`saysAccountExists`).
- A run any adapter left under Needs you or failed with such words (the site families' own
  hand-offs) is recorded the same way, from what the site said.
- A site that keeps one account per person, where another profile here has it, says "Account
  already exists" too (another profile's), rather than skipped.

The site list's and the panel's pill say "Account exists" and the reason "Account already exists:
..."; a run's row says "Account exists", and its tally counts them ("1 account already existed").

## 3. Mark all as done

Needs you (each section's, and a run's summary, each profile of it) has **Mark all done**: after a
confirm, every site there that needs the chosen profile is recorded done by the user
(`SiteRecord.markedDone`, its last outcome and what it needed kept), so YOLO runs leave it out,
and its pill says "Marked done". **Undo** for a minute after takes them all back; later, each one
is taken back alone from the Needs you card's "Marked done by you" list, where it needs the profile
again as before. A run's summary marks its own Needs you sites of each of its profiles ("Mark them
done"), another profile's read from its own ledger.

## Proved on dev

In test mode, with every site host unresolvable but a local stand-in for seven quote sites and two
sign-ups, a throwaway account (deleted after) with two made-up profiles: two Quotes runs at 2 and
2 at once (4 at once in all, no site in both profiles at once, the starts alternating), a scheduled
Prequalification run of both at the same time, Mark all done with its Undo and one site taken back
alone, Sam Jr's sites marked from the run's summary, and a sign-up that left the profile under Needs
you ending as "Account already exists" alone and in a Needs you pass. The shots are in firstmate's
`data/pq-multi-profile-runs/e2e/shots`.
