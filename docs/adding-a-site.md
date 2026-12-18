# Adding a site

OneProfile fills these kinds of site from the user's saved, encrypted profile:

- **Prequalifications** (`PrequalAdapter`): soft-pull credit prequalification forms. The run fills
  the form and stops on the final button, which the user clicks. Only a real YOLO run of the
  section (the app's, or `--yolo ... --create-accounts`) clicks it, and only where that page itself
  says checking won't affect the credit score, is a soft pull or a prequalification check, or
  needs no credit check, and mentions no hard inquiry or hard pull (`src/main/adapters/softPull.ts`;
  the site's `softPullPhrases` count there too). Any other is left under Needs you, to review
  before submitting; a lender's rate check whose pages name a later hard inquiry is filled and
  never submitted by the app at all (see [A review-only rate check](#a-review-only-rate-check)). A submitted one's result (offers shown, approved, declined, no decision) goes
  to the site ledger in the site's own words.
- **Hard pull applications** (`HardPullAdapter`, `kind: "hardpull"`, ids ending in `-apply`):
  reputable issuers' and lenders' own credit applications (a bank's card, a store card through the
  retailer's issuer, a personal loan), each a hard credit check once submitted. Listed under their
  own Hard pull tab, a paid plan's like Prequalifications (never the free trial's), and left out of
  an Everything run unless its confirmation picks them. The run fills the application up to the
  first step that may send it and stops there for the user to review and submit it themselves: the
  app never clicks anything on that step, in any mode (see [A hard-pull application](#a-hard-pull-application)).
- **Sign-ups** (`SignupAdapter`, `kind: "signup"`): free site accounts. The run fills the
  create-account form from the profile and a saved account password (see "A password" below), ticks required terms
  boxes, unticks optional marketing boxes the site ticks (see "Marketing boxes" below), and in a
  real run started by the user clicks the create button. Test runs stop on that button instead. An optional field that won't take the
  profile's answer is emptied again and left, never handed to the user; only what the site
  requires is, and the email, password and names, which every account needs, and a username
  where the form asks for one.
- **Quotes** (`QuoteAdapter`, `kind: "quote"`, ids ending in `-quote`): insurance and plan quotes
  (auto, home, renters, pet, life, dental, vision, travel). The run fills each step from the
  profile, its Driver, Vehicle, Pet, Home and Health fields among them, and in a real run clicks
  the button that shows the price; a test run stops on it. `submit` matches only that button,
  never one that buys, binds, enrolls, applies or checks out. A question the profile leaves unset
  goes to the user (Needs you), as on any site. A quote is listed under its own Quotes tab and
  counted as done once the price shows, not as an account, unless asking for it also makes one
  (`account: true`, Lemonade's). Its category is its own (`"services"` for insurance, `"dental"`,
  `"vision"`, `"pets"` or `"travel"` where that fits better).

Each site is one file. Adding a site means adding that file and editing nothing else, so many
workers can add sites in parallel without merge conflicts.

## Layout

| Path | What lives there |
|---|---|
| `src/main/sites/<id>.ts` | One site. The file name is the adapter id, in kebab-case. |
| `src/main/sites/families/<family>.ts` | Code shared by brands that run one account system or one application (e.g. `shopify-accounts.ts`, `anf-join.ts`). Never treated as a site. |
| `src/main/adapters/kit/` | Engine-owned helpers for sites (see [Kit helpers](#kit-helpers)): cookie banners, pop-ups, links, email-first pages. |
| `src/main/adapters/` | The engine: `stepFiller.ts`, `questions.ts`, `guards.ts`, `types.ts`. |
| `src/main/sites.generated.ts` | The registry, written by `scripts/sites.mjs`. Gitignored; never edit it. |

`scripts/sites.mjs` imports every `src/main/sites/*.ts` into the registry in sorted order.
`node build.mjs`, `npm run typecheck` and `npm test` all run it first, so a new file is picked up
by the next build. The app lists prequalifications first, then sign-ups, each alphabetical by name.

### How a site reaches the app

There are two builds of the app (`PQ_BUILD`, `build.mjs`):

- **Internal**, what `node build.mjs` builds, and every command on this page uses: every site file
  in the app, and `dist/sites.js` for a spool runner of another checkout. The owner's runs, the
  spool runners (which build master) and the workers adding sites all run it, as before.
- **Customer**, `PQ_BUILD=customer node build.mjs`, what `npm run release` builds: no site file at
  all. Its sites come from the backend's site catalog (`GET /sites`): the same bundle as
  `dist/sites.js`, signed with the environment's KMS key, which the app checks before it runs a line
  of it, for a signed-in account that may use the app on one of its computers
  (aws-architecture.md, "Phase 6, as built"). The release refuses a build with a site in it.

So a new or fixed site reaches every environment's apps once its file is merged to master: the
GitHub workflow `.github/workflows/catalog.yml` publishes dev's, staging's and prod's catalogs on
each push to master that changes `src/main/sites/`, and signed-in apps take it within 30 minutes
(deployment.md, sections 15 and 16). Nothing in a site file changes for it, and nothing needs
remembering. To publish by hand: `PQ_ENV=dev npm run catalog` (deployment.md, "Publishing the
site catalog"). A site's code reaches customers with the
engine code it imports (`adapters/`, `kit/`, `families/`), so an engine change that an older app
can't run raises the catalog's format (`CATALOG_FORMAT` in `src/main/catalog.ts`), which is engine
work.

## What a site task may touch

A site task creates or modifies only:

- its own `src/main/sites/<id>.ts` files, and
- for a family of brands, its `src/main/sites/families/<family>.ts`.

Everything else is engine work: `src/main/adapters/**` (including `kit/`), `cdp.ts`, `main.ts`,
`profile.ts`, `src/shared/**`, the renderer, `test/**`, `scripts/**`, `build.mjs`,
`package.json` and `docs/**`. Engine work is its own task, and only one engine task is in flight
at a time. Firstmate rejects a site branch that touches any other path.

Site files may import from the engine, `kit/` and `families/`, but never from another site's
file. Code two sites share goes in a family file (same brand family) or, through an engine
task, in `kit/`.

### When a site needs something the engine can't do

1. Work around it inside the site file if you can: one of the site's own rules in `fillSteps`
   (see [Site rules](#site-rules)), a constant, a small local helper, a click before `fillSteps`.
2. Otherwise write a one-line engine request in your report, with the field's exact wording or
   the page evidence (control type, options, button text).
3. If the site can't work without it, report the site as `needs-engine` and move on.

Firstmate turns accumulated requests into engine tasks.

### Promotion rule

A site-specific rule (a regex, a question, a pop-up closer) lives in the site file until a
second site needs it. At that point an engine task moves it into the global tables or `kit/` and
deletes the local copies. Don't copy another site's helper into your file; ask for the
promotion.

## Site rules

`fillSteps(ctx, rules)` takes five optional rules of the site's own, for what the global tables
don't cover (and `standingNotice`, a prequalification's footnote repeated on every step, which a
test run reads past: see [A review-only rate check](#a-review-only-rate-check)). They are declared, with their full contracts, on `StepRules` in
`src/main/adapters/stepFiller.ts`. Each stays in the site file until a second site needs it
(the promotion rule above).

| Rule | For | Instead of editing |
|---|---|---|
| `questions: SiteQuestion[]` | Fields the global questions don't recognise or answer wrongly, checked before them. | `QUESTIONS` in `questions.ts` |
| `existingAccount: RegExp` | A sign-up's own wording for "this email already has an account". | `EXISTING_ACCOUNT*` in `stepFiller.ts` |
| `existingAccountAt: string` | A selector for the sign-in step a known email gets, where no wording or button tells it from the next step (Tory Burch's "Welcome back"). | special cases in `fillSteps` |
| `blockers: SiteBlocker[]` | A site's own code box or bot check, handed to the user (an emailed code box marked `emailed: true`). | `BLOCKER_PROBE` in `guards.ts` |
| `beforePage(ctx, scan)` | Actions at the start of every step, e.g. closing a pop-up that comes back. | special cases in `fillPage` |

```ts
import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import { clickIfShown } from "../adapters/kit/popups";

/** Example asks for first and last name in one box, and which store is nearest. */
const QUESTIONS: SiteQuestion[] = [
  { id: "yourName", ask: [/^your name\b/], controls: ["text"], answer: (p) => text(`${p.firstName} ${p.lastName}`) },
  { id: "nearestStore", ask: [/nearest store/], controls: ["select"], answer: () => null }, // the user picks
];

// In the adapter's fill(ctx):
return fillSteps(ctx, {
  next: /^continue$/i,
  submit: /^create account$/i,
  signUp: true,
  questions: QUESTIONS,
  existingAccount: /\bfound an online account with this e-?mail\b/i,
  blockers: [{ text: /enter the 6 digit code/i, what: "the code it emailed you" }],
  // A pop-up that comes back on every step.
  beforePage: async ({ cdp }) => {
    await clickIfShown(cdp, "[data-close-offer]", 1000);
  },
});
```

- A question's `answer(profile, field)` returns `text(...)`, `choice(pattern)`, `check()`,
  `uncheck()`, `leave()` (leave the field as the site has it), or `null` for a known question the profile
  can't answer, which a required field hands to the user and lists as a site question (below).
  Reusing a global question's id gets that question's handling: a sign-up's `termsAgreement` is
  ticked.
- A blocker shows by its `text` on the page or its `selector` (an input counts while empty). Match
  something that goes away once the user is done, or the run asks again on the next step. The
  global checks in `guards.ts` already hand off CAPTCHA frames, an unticked "I'm not a robot" box
  drawn on the page, Cloudflare's and Imperva's challenge pages (`IMPERVA_CHALLENGE` names
  Imperva's frame, for a site that waits for its page or the challenge), Cloudflare Turnstile's
  "Verify you are human" box, HUMAN's press-and-hold, DataDome's slider and one-time-code boxes on
  screen. DataDome's device check, a Turnstile box and Cloudflare's challenge page are given 15 s
  to clear themselves first, and a Cloudflare page that stays is loaded again once. Don't add a
  site copy of any of them.
- `beforePage` runs before the page is judged, also on pages that turn out to be a sign-in or a
  results page, and again after a hand-off: check `scan` before typing anything, and make it safe
  to run twice. With `form` set, `scan` holds only the form's own fields and buttons, never a
  pop-up's: close a pop-up by its selector (`clickIfShown`, `closeKlaviyoPopup`).

### Site questions

A required question the profile has no answer for is a site question: one no question
recognises, one the site's own `questions` answer with `null` (a theme park's "Select Home Park"),
or a dropdown or radio group none of whose options fits the profile's answer (ASICS lists no
gender for a non-binary profile). When a run hands it to the user, it is also kept with the
profile (`siteQuestions`, in the encrypted store), one entry per site and wording: the site, the
question as the site words it, text or choice, and a choice's options (a custom dropdown is opened
to read them), never a profile value. The hand-off says so, and the user answers it once under
Profile > Site questions. Later runs on that site fill it from that answer, matched by the
question's wording, small changes allowed (`sameQuestion` in `adapters/siteAnswers.ts`), and a
choice by its option's text; one the site turns down is unanswered again, with what the site
said. Checkboxes and password boxes are never site questions, and a code, the password, the SSN
or the security question never comes from one.

So a site file needs nothing for a question only the user can answer: leave it unrecognised, or
give it a site question answering `null` where the global questions would answer it wrongly. Put
a question a site report finds ahead of time in `SITE_QUESTIONS_LISTED`
(`src/main/siteQuestionsListed.ts`), with its exact wording, control and options, and bump its
version, so the user can answer it before any run asks.

### Controls the filler drives

A site file needs no code of its own for these; the filler reads and fills them like any box:

- Native boxes, lists, radios and checkboxes, and ARIA ones (a `role=combobox` button or box that
  opens a listbox, `role=radio` and `role=checkbox` widgets), headless libraries' included: Base
  UI's and MUI's selects keep their value in a hidden input (`aria-hidden="true"` with
  `tabindex="-1"`), which is never a field of its own; it names the dropdown and says whether it is
  required. A dropdown still showing its placeholder (`data-placeholder`) is unanswered.
- A date drawn as spinbuttons for its month, day and year (MUI X's date fields, NFL's; React
  Aria's): one field, typed part by part, known by its group's label.
- A range slider, native (`input type=range`, MUI's) or ARIA (`role=slider`, Radix's): set to the
  profile's figure, snapped to its step. A figure outside its range leaves it for the user.
- A list wrapped in its label (BigCommerce's Stencil) is labelled by the label's own words, never
  its options. A label marked required by a leading `*` ("*Username:") is read without it by the
  global questions.

### Optional fields

The run fills every optional field it recognises. Read the site's form script for anything an
optional field unlocks or requires: a phone number that makes a marketing-texts box required
(Benefit), or split date boxes the site checks as one date (H&M). If filling it can block the
create button, leave it with a site question, `answer: () => leave()`, and say why in the doc
comment. An optional field that fails anyway is emptied again and skipped.

### Marketing boxes

A sign-up never opts the user in to marketing. An optional checkbox or switch that signs up for
emails, newsletters, offers, promotions, deals or marketing texts is unticked when the site ticks
it (`planSignUp` in `questions.ts`), and the log says so. A site file needs nothing for it, and
says "unticked" in its doc comment, not "left as it is". Three kinds of box stay as the site has
them (the first two with a log line when the site ticks them):

- one the site marks required (its `required` attribute, `aria-required`, or a label ending in
  `*`);
- one that also agrees to terms, a privacy policy or an age (Journeys' text alerts box ends "I
  agree to the Terms of Use"): it may be what the create button needs;
- one that joins a rewards or loyalty program rather than a mailing list.

A required box that also signs up for marketing is ticked or handed to the user as any required
box is, and the account is created with that marketing, which the site file's doc comment notes
(Staples, Wrangler, HSN). One that also agrees to terms or a privacy policy is ticked, on a
sign-up or a prequalification, and the log says so (First Progress' resident certification, which
also agrees to marketing texts). If the create or Next button stays greyed out once a box is unticked,
or goes away, the run ticks it again and says so. A label whose `*` only points to fine print
(DSW's "Sign up for emails & get 10% off today!*") reads as required: give it a site question
answering `uncheck()`, and say in the doc comment that the form leaves it optional.

A terms box the site doesn't mark required, or words so that no question knows it (Pet Food
Express' "Terms, conditions, and privacy agreement", Unity by Hard Rock's unlabelled
`consentTerms`), is ticked when the create or Next button stays greyed out without it, or when the
site turns the create button down asking for its terms to be agreed to; the log says so. A box for
texts or calls never is.

### A sign-in form beside the create form

A sign-up never fills a sign-in form: a `<form>` with a box marked
`autocomplete="current-password"` that shows nothing only a create form asks for (a name box, a
second or new password, a terms box, or a password labelled "Create password" or the like). A
create form that marks its new password as a saved one and shows any of those (Express, StubHub)
needs nothing in the site file; one that shows none (trivago's page holds only its "Create
password" box) names that box in `StepRules.newPassword`.

A step whose button sits in such a form, with nothing filled, goes to the user rather than being
clicked or stopped on as ready: an email-first page whose form already holds the password box a
known email gets, hidden and marked as a saved one, reads as a sign-in form (Trust & Will's "Your
email", JamBase's `user_login`), so nothing on it is filled. Type its email in the site file
(`submitEmailStep`, `enterEmail`), and run `fillSteps` from the step after it. Nor is a create
step a test run's to stop on when the run filled nothing at all and none of the page's boxes holds
anything: that too goes to the user, so a test run never reads as ready with nothing typed.

### A username

A sign-up box that asks you to choose a username ("Username", "Create a username", "Screen
name", "Choose your user ID") is the global `username` question: it types the profile's
username, and goes to the user when the profile has none. A box that takes an email too ("Email
or username", "User ID or email") is the email's, and a box is known by its label's own wording,
never by a name or autocomplete of "username", which email boxes carry too. A username box the
label doesn't name (Alaska's web component) gets a site question with the id `username`, which
keeps the global handling.

- The site's own rule (length, allowed characters), read from its scripts or its hint, goes
  through `withUsernameRule`, so a saved username that doesn't fit goes to the user instead of
  being refused (`southwest-signup.ts`, `delta-signup.ts`). Where the site also takes the email
  instead (Alaska), the site question types the email when the username doesn't fit.
- A username the site refuses (taken, or not its length or characters) goes to the user with
  what the site says beside the box: when the box is flagged invalid as it is filled, or when the
  create button is clicked and the site stays on the form. Where the site suggests usernames in
  its place (edX's "Suggested: ..." buttons), the run takes the first one instead, and sends the
  form again. What the user fills there during the hand-off is kept: a box that wouldn't take the
  profile's answer is never typed over again.
- A username asked after the account is created (Grailed's "Now add a username") is filled by a
  second `fillSteps` scoped to that step, only when the profile has one; without one, a site
  blocker on its box hands the step to the user.

### A password

The profile holds up to four account passwords: the main one, one without special characters
(letters and digits only), a long one (16 or more characters), and a long one with a special
character (15 or more characters, at least one of `!@#$%^&*`). A sign-up types one of them
into every password box the site's form has, the main one unless something below picks another.

- The site's own rule (length, allowed characters, kinds it requires), read from its scripts, the
  box's pattern or what the site says when it turns a password down, goes through
  `withPasswordRule`: the run types the first saved password that fits, in the order main,
  without special characters, long, long with a special character, and hands the boxes to the user when none does
  (`buckle-signup.ts`, `caesars-signup.ts`, `families/pvh.ts`, `families/cornerstone.ts`). Declare the rule wherever it is
  known: a site with a declared rule never gets another password tried.
- A site without a declared rule that turns the typed password down, as it is typed or once the
  create button is clicked, and says why in words about characters, symbols or length ("Password
  must be 8 to 32 characters with numbers, letters, or !@#$%^&*"), gets the page filled once more
  with the next saved password that fits what it says (`nextPassword` in `passwords.ts`), and the
  create button clicked again. Once per run; when none fits, the box goes to the user as before.
- A profile can also keep a password for one site only (`Profile.sitePasswords`, by site id, in
  the encrypted profile and never shown), for a site that takes none of the four: a run of that
  site types it first, and a site rule or a retry still picks among the four after it. A site file
  needs nothing for it.
- Which saved password the account was created with is kept in the site ledger by name only
  ("no-special", never the value), and the site's row shows it, so the user knows which one signs in.

### A CAPTCHA beside the create button

A site whose form shows a CAPTCHA on every or most loads is not added (see
[rule 9](#rules-for-every-site-never-break)). A sign-up whose create form can show one now and
then (a reCAPTCHA checkbox, a Cloudflare Turnstile box, or an unticked box reading "I'm not a
robot" drawn on the page without a CAPTCHA frame, as SAP Customer Data Cloud draws it), such as an
invisible check that can turn into a checkbox (Samsung's), sets `captchaAtSubmit: true` on the
adapter. The run then fills the form instead of handing the page over as it loads, and asks the
user to tick the CAPTCHA, if one shows, just before it clicks create. A test run stops there, ready
to submit. A prequalification sets it for a CAPTCHA beside its final button, which the user ticks
with their own submit.

### A code or link the site emails

A sign-up whose site emails a code or a link that finishes the account declares who sends it on
the adapter, `emailed`, so a run can read it from the user's Gmail once they have connected it
([Gmail codes](gmail-codes.md)): `emailed: { from: ["example.com"] }` for a code, with `confirm`
for a button that sends it in where nothing else clicks it, or
`emailed: { from: ["example.com"], link: "example.com" }` for a link. A code box the global checks
don't know is a site blocker marked `emailed: true`. Name the senders only from evidence (the
site's own domain, a mailer the site's platform uses); leave the declaration off otherwise.
Without Gmail, or when nothing arrives, the step goes to the user as before.

### A hard-pull application

A hard-pull site's file fills with `fillApplication` (`src/main/adapters/kit/application.ts`),
never `fillSteps` itself, and sets nothing that submits (the build fails otherwise,
`scripts/check-sites.mjs`):

```ts
import { fillApplication } from "../adapters/kit/application";
import type { HardPullAdapter } from "../adapters/types";

/** Example Bank's Cash card application (example.com/cards/cash, "Apply now"). */
export default {
  kind: "hardpull",
  id: "example-cash-apply",
  name: "Example Bank Cash",
  startUrl: "https://apply.example.com/card?product=cash",
  allowedDomains: ["example.com"],
  fill: (ctx) => fillApplication(ctx),
} satisfies HardPullAdapter;
```

`fillApplication` moves on with Next or Continue (its own `next` may never match a button that
submits, applies, agrees or signs, which it refuses before the run starts), and sets
`StepRules.hardPull`; the app sets `AdapterContext.hardPull` for the kind too, so either one alone
keeps the guard on. Before any button on a step is clicked, the engine's application guard
(`applicationStopReason` in `testStop.ts`) asks whether the step may send the application: it is
the last step (the site's `submit` shows and no `next`), its button to go on reads as submitting,
applying, signing or agreeing, it holds a box that agrees, consents, authorizes or certifies, it
asks the SSN, or it says (on screen, or behind a link, button or tooltip on it) anything about
credit or consumer reports, a hard inquiry, an e-signature or electronic-records consent, a "By
clicking ..." agreement or a certification that the details are true. A notice to lift a credit
freeze before applying alone doesn't count. The first such step is where the run ends:

- a real run (single, YOLO or a pass over Needs you) fills it, hands what the profile can't answer
  to the user as any run does, and stops there ("ready to submit"), nothing on it clicked; its boxes
  that agree, consent, authorize or certify are left unticked for the user, as ticking them is part
  of applying. A YOLO run sets it aside under Needs you, ready to submit, for a run the user watches;
- a test run (and a health check) stops before typing anything on it.

So a test run of a hard-pull site shows where a real run will stop: read its log before adding it.
A flow whose first page already stops the run (its terms and "Agree and continue" before any box,
Citi's) gets no file, as a run would fill nothing. A site whose page starts the application from a
card's own page builds the link there: `followLink(cdp, /^apply now\b/i, host)` (`kit/links.ts`)
opens its address in the panel, where a new window wouldn't follow. Its outcome is told to the
backend as `ready` (the site worked), not as one under Needs you.

### A review-only rate check

A lender's own soft-pull rate check whose pages also say a hard inquiry follows once an offer is
accepted (Upgrade's footnote: "we perform a soft inquiry on your credit report, which won't impact
your credit score ... When your loan is funded, we perform a hard inquiry") could never be
submitted by a YOLO run, whose final page must mention no hard inquiry. It is listed as a
prequalification that the app fills and never submits, in any mode: the user reviews it and
submits it. Its file sets `reviewOnly: true` and fills with `fillRateCheck`
(`src/main/adapters/kit/rateCheck.ts`), never `fillSteps` itself (the build fails otherwise):

```ts
import { fillRateCheck } from "../adapters/kit/rateCheck";
import type { PrequalAdapter } from "../adapters/types";

/** Example Lending's rate check: "Checking your rate won't affect your credit score". */
export default {
  id: "example-loan",
  name: "Example Lending Personal Loan",
  startUrl: "https://www.example.com/check-your-rate",
  allowedDomains: ["example.com"],
  softPullPhrases: ["won't affect your credit score"],
  reviewOnly: true,
  fill: (ctx) => fillRateCheck(ctx, { next: /^continue$/i, submit: /^check my rate$/i, standingNotice: FOOTNOTE }),
} satisfies PrequalAdapter;
```

- `fillRateCheck` sets `StepRules.reviewOnly`, which the engine enforces whatever the run says
  (`runGuard` in `stepFiller.ts`): the run's `allowSubmit` and `prequalSubmit` count for nothing, an
  older app's included, and the rules can't make it a sign-up or a quote. It refuses a `next` or
  `skip` that matches a button that sends or agrees to the check ("Check my rate", "Submit").
- A real run stops, with the step filled, on the final step or on the first step a test run would
  stop at (the SSN, a box agreeing to a credit check, a button naming the check, credit or
  hard-inquiry wording): it never clicks a button that may send the check. The run ends "ready to
  submit", with the lender's own soft-inquiry sentence quoted in its message; a YOLO run sets it
  aside under Needs you, to review. Its outcome is told to the backend as `ready` (the site worked).
- `standingNotice` names a footnote the site repeats on every step, which would otherwise stop a
  test run on the first step (see `StepRules`). Match its own sentences, whole and anchored.
- Only where the rate check itself is a soft inquiry by the lender's own words, shown where filling
  starts (`softPullPhrases`). A check that is itself a hard inquiry, or an application, gets no
  prequalification file.

### A simple sign-up

The Simple sign-ups section (its own tab in the site list, and its card on the Overview, with a
YOLO run of only them) lists the sign-ups that ask for no SSN or other government ID and need no
code or link from the user's email to finish the account; they are under Sign-ups too. A new site
needs nothing for it: `isSimpleSignup` (`src/main/simpleSignups.ts`) reads it from the adapter,
so it holds wherever the site was loaded from. A sign-up is simple unless it declares `emailed`
(a code or a link) or `asks`:

- `asks: ["emailed-link"]` (or `"emailed-code"`) where the site emails what finishes the account
  but no sender is known to declare `emailed` with: a page or reply after the create button such
  as "Check your inbox", "You must confirm your account" or "You have to confirm your account
  before continuing" (`tireagent-signup.ts`, `wowafrican-signup.ts`). Say so in the doc comment.
- `asks: ["government-id"]` where the form asks an SSN, a driver's license or passport number, or
  another government ID (`enterprise-signup.ts`).

The build fails, naming the file, when a sign-up's file or family file shows more than these say:
a code box marked `emailed: true`, a government ID question (`ssn`, `driversLicense...`), or a
`testRunSideEffect` that emails. A CAPTCHA or bot check now and then doesn't make a sign-up less
simple.

### A platform

Every site runs on a platform: the account system or shared sign-in service it depends on, whose
limits and changes reach every site on it at once (`src/main/platforms.ts`). Shopify, for one,
sends an email address about five sign-in codes across all its stores, then none for hours. A
site that imports a family file is on that family's platform, found from the import itself, so
a new family file needs no other edit: one whose name says Shopify, SFCC (Salesforce Commerce
Cloud) or Magento joins that platform, and any other is a platform of its own. A site whose
platform its imports don't show sets `platform` on the adapter: `"sfcc"` for a Salesforce
Commerce Cloud store (its forms are `dwfrm_...`), or the id of the shared sign-in service it
signs in through. Any other site is its own.

`node scripts/platforms.mjs` counts the sign-ups on each shared platform (`--sites` lists
them), and `npx electron . --list-sites` gives each site's. No shared platform may hold more
than 22% of the sign-ups (the rule is "about 20%"; `PLATFORM_CAP` in `src/main/platforms.ts`): the build fails, naming the platform and its count, once one does, so
one platform's limit can't again take hundreds of sites at once. Add sign-ups on other platforms
first.

### A category

The site list groups and filters sites by category (`src/shared/categories.ts`): retail by what
it sells, dining, travel, health care, dental, vision, pharmacy, fitness, pets, entertainment,
education, services, and finance for every prequalification. A new site needs no edit for it:
its name and start page's domain give it ("Grove Dental" and grovedental.com are dental,
"Planet Fitness" fitness), and a sign-up whose name says nothing of what it sells lands under
"Stores and marketplaces". Where that's wrong, set `category` on the adapter (`"retail-beauty"`
for a cosmetics brand); a site made by a family's factory sets it on what the factory returns:
`export default { ...shopifyAccountsSignup(...), category: "retail-beauty" }`. The sites listed
before categories have theirs in `src/main/siteCategories.ts`.

### A form inside a frame

A site that hosts its form in an iframe fills it through `ctx.cdp.inFrame(url)`, the first frame
whose address matches `url`: `const form = { ...ctx, cdp: ctx.cdp.inFrame(FORM_FRAME) }`, then
`fillSteps(form, ...)` and any clicks on `form.cdp`. The frame may come from another origin than
the page (Disney's MyDisney frame, from `cdn.registerdisney.go.com`), but its address must be
within `allowedDomains`: a matching frame from anywhere else is never read or typed into, and
the run fails naming its host. Scans, the global checks and `beforePage` then see only the
frame; check the page itself (a cookie banner, a bot check) on `ctx.cdp` first. See
`carnival.ts` (same origin) and `disney-signup.ts` (another origin).

## Kit helpers

From `src/main/adapters/kit/`, for what happens before or around `fillSteps`:

| Helper | Does |
|---|---|
| `clickLink(cdp, text)` (`links.ts`) | Clicks the visible link whose text, aria-label or title matches, e.g. `/^create an account$/i`. `clickButton` from `stepFiller.ts` is its counterpart for buttons. |
| `declineCookies(cdp, banner?)` (`cookieBanner.ts`) | Answers a cookie banner with the choice that shares the least, if it shows: by default its reject button, else its settings and their confirm button. `{ reject }` or `{ settings, confirm }` give the banner's own wording instead; `{ oneTrust: true }` answers a OneTrust banner by its ids, `{ osano: true }` an Osano one by its class names. |
| `clickIfShown(cdp, selector)` (`popups.ts`) | Clicks a pop-up's close button if one shows. |
| `clickButtonIfShown(cdp, text, timeoutMs?)` (`popups.ts`) | Clicks the button whose text matches if one shows within `timeoutMs` (5 s by default), e.g. a notice's `/^i understand$/i`: `clickButton` without the failure when none shows. |
| `closeKlaviyoPopup(ctx, timeoutMs?)` (`popups.ts`) | Closes a Klaviyo email-offer pop-up (Morphe, Paula's Choice) by its markup, if one shows within `timeoutMs` (1 s by default), whatever the scan is kept to. |
| `closeOfferPopup(ctx)` (`overlays.ts`) | Closes Attentive's text-offers pop-up (Crocs, Talbots). It takes the keyboard focus, and while it is open no box can be typed into. |
| `enterEmail(ctx, page)` (`emailFirst.ts`) | Answers an email-first page shared by sign-in and sign-up, telling a new email from a known one. |
| `submitEmailStep(ctx, box, button)` (`signupSteps.ts`) | Types the email into an email-first box and sends it on, once. |
| `withPasswordRule(ctx, rule, takes)` (`password.ts`) | The context to fill a sign-up with, given the site's password rule (a pattern, or a function of the password and profile) and the rule in words ("Lids takes only passwords of 8 to 20 characters"): one that types the first saved password that fits (main, without special characters, long, long with a special character), else one without any, so the password boxes go to the user. See [A password](#a-password). |
| `withUsernameRule(ctx, rule, takes)` (`username.ts`) | The same for the profile's username, given the site's username rule ("Delta takes only usernames of 6 or more letters and digits, not all digits"): `ctx` when the saved username fits, else one without it, so the username box goes to the user. See [A username](#a-username). |
| `LEAVE_SFCC_PHONE` (`questions.ts`) | A site question leaving a Salesforce Commerce Cloud form's optional phone (`dwfrm_profile_customer_phone`) empty, where a number opens or requires a marketing-texts box, consents to marketing calls or texts, or feeds a texted code. Say which in the doc comment. |

## Exploring a site

Two tools replace scratch explore adapters, which are never registered or committed.

**`--explore`** opens a site's start page, takes the steps you give it, and writes what every page
showed: its fields as the filler reads them, buttons, links and frames, with labels redacted and
no values. It only loads pages and clicks links and buttons; it never types into or fills a
field.

```
node build.mjs
npx electron . --isolated --explore <id or https:// address> \
  [--steps "link:^sign in$;;button:^create an account$;;goto:https://..."] \
  [--domains example.com,example-id.com] [--out /tmp/<id>-explore.json]
```

- The target is a registered site id or an `https://` address. The panel stays within the site's
  `allowedDomains`, or for an address its domain, unless `--domains` names others.
- Steps are separated by `;;`: `link:<pattern>` and `button:<pattern>` click by text (patterns
  are case-insensitive), `goto:<url>` opens an address, and `frame:<pattern>` goes on inside the
  frame whose address matches (within the allowed domains, whatever its origin): the pages read
  and the clicks after it are the frame's, until a `goto` step. A page's `frames` in the dump
  list their addresses.
- Each page prints one `EXPLORE` line; the dump's path is on the `EXPLORE DUMP` line (by default
  under the run's storage folder, `explore/`). A step that fails is recorded with the page it
  failed on, and the next step is tried. A bot check gets the time a run gives it to clear
  (Cloudflare's page is loaded again once); one that stays ends the walk on an `EXPLORE stopped`
  line, as no step can be taken on it. The exit code is 1 if any step or the run failed or the
  walk stopped early.

**`scripts/plan-fields.mjs`** runs the question planner over a dump's fields with the test
profile (`test/profile.ts`) and lists, page by page, which fields a run would answer (and with
what), which it would leave, and which would go to the user. It is the build-phase signal that
stands in for a live fill.

```
node scripts/plan-fields.mjs /tmp/<id>-explore.json [--signup]
```

A sign-up site's dump (or `--signup`) is planned as a sign-up. The site's own `questions` aren't
in the dump, so a field only they answer shows as going to the user.

### First-party-only loads

`--first-party-only`, with `--explore`, `--dump-site`, `--test-run`, `--test-yolo`,
`--health-check` or a `--test-mode` `--yolo-spool` runner (never one that creates accounts), loads a site's pages from its own domains only (`src/main/requestFilter.ts`):
the registrable domain of each of its `allowedDomains` and their subdomains, plus a short list of
CDNs and identity providers forms need (`INFRASTRUCTURE`). Every other request (ads, analytics,
trackers) is blocked, a redirect off the site is stopped, and no popup opens. Each host blocked is
printed once, `BLOCKED <third-party|redirect|popup|blocked-domains> <host>`, and written, names
only, to the file on the `FIRST-PARTY-ONLY` line (`blocked-hosts/` in the run's storage folder,
or `--blocked-log <file>`).

```
npx electron . --isolated --first-party-only --test-run <id> > /tmp/<id>-run.log 2>&1
```

Every run, real ones included, also never contacts a host listed in the blocked-domains file
(one host a line, `#` comments; a host blocks its subdomains too), read as the app starts:
`--blocked-domains <file>`, else `PQ_BLOCKED_DOMAINS`, else `blocked-domains.txt` in the app's
userData folder.

## How to add a site

1. Find the site's real start page: the create-account page (sign-up) or the soft-pull start
   page (prequalification). `--explore` an address and `plan-fields` its dump (see
   [Exploring a site](#exploring-a-site)) to see what the filler would do there.
2. Create `src/main/sites/<id>.ts`. Sign-up ids end in `-signup`, e.g. `home-depot-signup.ts`;
   hard-pull applications' in `-apply` (see [A hard-pull application](#a-hard-pull-application)).
   The default export is the adapter, checked with `satisfies`:

   ```ts
   import { fillSteps } from "../adapters/stepFiller";
   import type { SignupAdapter } from "../adapters/types";

   /**
    * Example signs in and creates accounts from one email-first page: after Continue, a new email
    * gets the create-account form. Notes on the flow go here: they are the site's documentation.
    */
   export default {
     kind: "signup",
     id: "example-signup",
     name: "Example",
     startUrl: "https://www.example.com/account",
     allowedDomains: ["example.com"],
     fill: (ctx) => fillSteps(ctx, { next: /^continue$/i, submit: /^create account$/i, signUp: true, maxSteps: 6 }),
   } satisfies SignupAdapter;
   ```

   A prequalification uses `satisfies PrequalAdapter`, has no `kind`, and lists its
   `softPullPhrases`. See `discover.ts` (simple), `chase.ts` (one page), `carnival.ts` (iframe
   and cookie banner) and `credit-one.ts` (a step handed to the user, `ctx.handOff`). For sign-ups, see `sephora-signup.ts`
   (dialog, email first), `royal-caribbean-signup.ts` (sign-in page link to the form) and
   `target-signup.ts` (email-first page shared by sign-in and sign-up).
3. Build and typecheck:

   ```
   ln -s ~/prequal-checker/node_modules node_modules   # in a fresh worktree, if missing
   node build.mjs && npm run typecheck
   ```

   `npx electron . --list-sites` then shows the new id.
4. Live runs only when your task allows them. Each runs in its own fresh storage with a copy of
   the saved profiles, using the active one (the one the profile card shows), and stops itself at
   its time limit, 540 s unless `--time-limit <s>` says otherwise (the same holds for `--explore`):

   ```
   node build.mjs && npx electron . --isolated --test-run <id> > /tmp/<id>-run.log 2>&1
   ```

   `--profile <name>` runs it with another saved profile, by its name in the profile card's list
   (any case), and leaves the active one as it is; `--test-yolo`, `--yolo` and
   `npm run test:sites` take it too. `--test-yolo` and `--yolo` also take `--parallel <n>` (1 to
   4): that many of their sites at once, in one app, as the YOLO confirmation's "Sites at once"
   picks it. Never the same site twice at once, nor two whose emails could be taken for each
   other's, nor more sites of a code-limited platform than it will send the address codes.

   `--yolo-spool <dir> --create-accounts [--parallel <n>]` (or `--test-mode --isolated` in place
   of `--create-accounts`) keeps one app running the job files dropped into `<dir>`, each a site
   and the saved profile to run it in, several at once across every profile (src/main/spool.ts):
   the same rules as above across all of them, sites' starts 4 s apart (20 s for two of one
   shared platform), a site again only 30 s after its last run and at most 3 times in 15
   minutes, and the bot-wall wait. A job whose run says no `RUN`, `TEST` or `YOLO` line for 5
   minutes, or runs 12 minutes in all, is ended (`failed`, "No progress for ..." or "No result
   after ..."): its run is told to stop, its window closes 15 s later, and its lane is free at
   once, so a drain never waits past 12 minutes. Each job gets `results/<id>.json` and `logs/<id>.log`. A job
   naming a checkout runs its site from that checkout's `dist/sites.js`, which `node build.mjs`
   writes, so a site not yet on the runner's branch runs on the runner's engine.

   The log's first line, `ISOLATED <dir>`, names the folder with that run's page shapes (labels
   only, values redacted). `--isolated --dump-site <id>` saves the start page's fields. The rest
   of the folder (the profile copy, the browser storage) goes when the run ends, and the next
   run's start removes any such folder a day old that no running app holds: copy out what you
   want to keep.
   `npm run test:sites -- <ids>` runs several sites, four at a time, and writes a report to
   `test-results/sites-<time>.md`, with each site's whole log in `test-results/sites-<time>/`. A
   run that ended on a hand-off (a bot check, a field to fill) is reported as `needs-user`, with
   what it needed. The app ends itself once the process that started it is gone, so stopping a
   script or wrapper leaves nothing running.
5. Commit on your branch in the repo's style: one commit per site, or one per family file plus
   its sites. No co-author lines, no em dash characters.

### What the build checks

`scripts/check-sites.mjs` runs in `node build.mjs` and fails the build, naming the file, when:

- the file name isn't kebab-case, or isn't the adapter's id,
- the file name is one Windows keeps for a device (`con`, `prn`, `aux`, `nul`, `com1`, `lpt1` and
  the like), which no Windows checkout could have,
- two sites share an id,
- a sign-up's id doesn't end in `-signup`, or a hard-pull application's in `-apply` (or another
  site's does), or a hard-pull application's file (and family file) calls `fillSteps` itself, never
  `fillApplication`, sets `allowSubmit`, `prequalSubmit`, `signUp` or `hardPull: false`, or lists
  `softPullPhrases`,
- the start URL isn't https, or its host is outside `allowedDomains`, or `allowedDomains` is empty,
- a review-only rate check (`reviewOnly: true`) doesn't fill with `fillRateCheck`, calls
  `fillSteps` itself or sets `allowSubmit`, `prequalSubmit` or `signUp`, or a file fills with
  `fillRateCheck` without declaring `reviewOnly: true`,
- a file under `src/main/sites/` has a `console.log` or `DIAG` line left from exploring. Report
  progress with `ctx.log`, and never log profile values,
- one shared platform holds more than 22% of the sign-ups (see [A platform](#a-platform)),
- a sign-up's file or family file shows a code box marked `emailed: true`, a government ID
  question or a test run that emails, which its `emailed` or `asks` doesn't declare (see
  [A simple sign-up](#a-simple-sign-up)).

`tsc` (`npm run typecheck`) names a site whose default export isn't a valid adapter.

## Rules for every site (never break)

1. **Never submit during development.** Only use `--test-run`, which stops on the final button
   ("ready-to-submit"). Never run the app normally against a site, never click the final button
   yourself, and never call the site's sign-up or application API. A test run (and a health check)
   also never clicks any button, `next` included, on a step that may send the form whatever its
   button says. Any step that asks the SSN is one. For a prequalification or quote, so is a step
   with a credit, consumer-report or insurance-score disclosure or consent ("soft inquiry", "credit
   reports", "consumer reports", "credit-based insurance score", "authorize ... to obtain", "we may
   obtain ... credit", the FCRA, "By clicking ... pre-qualify"), on screen or behind a link, button,
   fold, dialog or tooltip on it (Nationwide's "Credit Notice"), or a box agreeing to one (State
   Farm's `consumerReportConsent`), and a step whose button names the check. For a quote, so is a
   step whose button reads as showing the quote ("Get my quote", unless the site's own `next` names
   it) or whose page says the button asks for it ("By clicking ... quote", "used to provide you
   with insurance quotes", Allstate's "get started"). For a sign-up, it is a step with its terms box
   on screen. It stops there with "test mode: stopped at the final step", before anything on the
   step goes to the user (`testRunStopsAt` in `stepFiller.ts`, `testStop.ts`); a quote counts as
   reached. Purefy's last step, the SSN with only a "Next", sent its prequalification from a test
   run before this guard existed, and Nationwide's "The basics" its consent before quotes had it.
   Know a one-question-a-page flow's last step before its first test run, and keep `next` off it.
2. **`submit` matches only the final button**, anchored (`^...$`): the button that creates the
   account, or the prequalification's final submit. `next` matches only buttons that move
   between steps; if the final button itself says "Continue", set `next: /(?!)/`. Where the
   create button reads like the Next button on other pages, gate them by page (see `StepRules`):
   `nextOnlyAt` and `createPage` by address, `nextOnlyIfText` and `submitOnlyIfText` by the
   page's text (Kroger's "Continue" on every step of its "Step N of M"). Check what a button
   really does (the site's scripts are the reliable source). Neither may match sign-in, social
   sign-in, newsletter, checkout or membership buttons.
3. **`allowedDomains`** lists only the registrable domains the flow visits, including an auth or
   identity domain only if the flow needs it.
4. **A hard-pull application is never submitted by the app**, in any mode: only the user does
   (see [A hard-pull application](#a-hard-pull-application)). Reputable issuers' and lenders' own
   applications only, open to the owner's state; never a mortgage, student-loan refinance or auto
   product.
   **Prequalifications are soft-pull only.** `softPullPhrases` must be wording the site really
   shows where filling starts. A hard-pull-only, invitation-only or no-prequal product gets no
   adapter. Where the final step words its soft pull in a way the global wording misses, a phrase
   of it in `softPullPhrases` lets a YOLO run submit it.
   **Before a new prequalification's first real run**, read its test-mode run: every page's title
   and the final step's disclosure, up to the button the run stops on. The site must call the check
   a pre-qualification or pre-approval, never an application, and must say that it won't affect
   the credit score. Its final button must be the pre-qualification button ("See if I
   pre-qualify", "Check my rate"), not "Apply" or "Submit application". If any page is titled
   "Apply ..." or the like, or the final disclosure can't be read without submitting, the site
   gets no real run: record it as skipped, with the title or the missing disclosure as evidence.
   A partner card's pre-approval page reached through an in-store or partner-location address can
   answer as an application ("Your application is complete") even where its start page says "no
   risk to your credit score" (the Bass Pro Shops CLUB Card, removed).
5. **Sign-ups are free accounts only.** Never start a paid membership, subscription, card
   application or purchase. Brands sharing one account system get one adapter whose name lists
   them all, since signing up on one creates the account on all.
6. **CAPTCHAs, bot checks and emailed codes go to the user** through a hand-off, when they are
   not a reason to drop the site (rule 9), except an emailed code or link a site declares, which
   a run reads from the user's Gmail when they have connected it ([Gmail codes](gmail-codes.md)).
   Never get around bot protection. If a site blocks the embedded browser outright, report it as blocked.
   Set `testRunSideEffect` when even a test run texts or emails a code, and run such a flow live
   at most once.
7. **Personal data:** never print, log, commit or screenshot profile values (a profile's name
   included, often a first name); don't read `profiles.bin` or any profile's `profile.bin`; no
   screenshots of filled pages. The saved passwords go only into real
   password boxes, and only exactly as saved: never reshaped, nor as their digits alone. Logs and
   the site ledger name which one went in, never its value. A box that won't take it as it is is
   emptied and goes to the user, unless another saved password fits ([A password](#a-password)). A site's own code that types it does
   the same.
8. **An existing account counts as done.** If the profile's email already has an account, the run
   stops with "existing-account"; don't try other emails.
9. **Drop a site** (no file) if it no longer exists, has no self-serve online flow, or only offers
   a paid membership. Report why, with evidence.
   **Sites that require CAPTCHA verification or an SMS code are not added**: a CAPTCHA or human
   check the user must solve on every or most loads (a checkbox on the form, or a bot check that
   doesn't clear by itself), or a code texted to the user's phone. A check seen on only some loads,
   and an emailed code or link, don't drop a site. Report a dropped site with the check or the
   text that drops it.
10. **Profile gaps:** a question the profile can't answer is handed to the user and listed under
    Profile > Site questions (see [Site questions](#site-questions)). Don't add profile fields
    yourself; report the question's exact wording, control type and options, and add it to
    `SITE_QUESTIONS_LISTED`.
11. **Products the owner declined get no adapter**, and research doesn't propose them again:
    Reach's personal-loan prequalification (it asks a self-rated credit-score band with no "not
    sure" option), student-loan refinance prequalifications (LendKey, Purefy's refinance) and
    mortgage pre-qualifications (U.S. Bank, Wells Fargo, Chase), all declined in October 2026.
    Sites the owner removed aren't added again either: 1A Auto's sign-up (1aauto.com), removed
    in October 2026 as unreliable (it often stopped on its username box); and Koala's restaurant
    brands beyond four (`families/koala.ts`), removed in December 2026: Koala makes one computer
    about 4 new accounts an hour across its brands, so more brands than that only made runs wait.
    No Koala brand is added while it holds four.
