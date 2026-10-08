# Adding a site

Prequal Checker fills two kinds of site from the user's saved, encrypted profile:

- **Prequalifications** (`PrequalAdapter`): soft-pull credit prequalification forms. The run fills
  the form and stops on the final button, which the user clicks. It never submits.
- **Sign-ups** (`SignupAdapter`, `kind: "signup"`): free site accounts. The run fills the
  create-account form from the profile and the saved account password, ticks required terms
  boxes, leaves optional consents as they are, and in a real run started by the user clicks the
  create button. Test runs stop on that button instead.

Each site is one file. Adding a site means adding that file and editing nothing else, so many
workers can add sites in parallel without merge conflicts.

## Layout

| Path | What lives there |
|---|---|
| `src/main/sites/<id>.ts` | One site. The file name is the adapter id, in kebab-case. |
| `src/main/sites/families/<family>.ts` | Code shared by brands that run one account system or one application (e.g. `urbn.ts`, `anf-join.ts`). Never treated as a site. |
| `src/main/adapters/kit/` | Engine-owned helpers for sites: cookie banners, pop-ups, links, email-first pages. |
| `src/main/adapters/` | The engine: `stepFiller.ts`, `questions.ts`, `guards.ts`, `types.ts`. |
| `src/main/sites.generated.ts` | The registry, written by `scripts/sites.mjs`. Gitignored; never edit it. |

`scripts/sites.mjs` imports every `src/main/sites/*.ts` into the registry in sorted order.
`node build.mjs`, `npm run typecheck` and `npm test` all run it first, so a new file is picked up
by the next build. The app lists prequalifications first, then sign-ups, each alphabetical by name.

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

1. Work around it inside the site file if you can: a constant, a small local helper, a click
   before `fillSteps`.
2. Otherwise write a one-line engine request in your report, with the field's exact wording or
   the page evidence (control type, options, button text).
3. If the site can't work without it, report the site as `needs-engine` and move on.

Firstmate turns accumulated requests into engine tasks.

### Promotion rule

A site-specific rule (a regex, a question, a pop-up closer) lives in the site file until a
second site needs it. At that point an engine task moves it into the global tables or `kit/` and
deletes the local copies. Don't copy another site's helper into your file; ask for the
promotion.

## How to add a site

1. Find the site's real start page: the create-account page (sign-up) or the soft-pull start
   page (prequalification).
2. Create `src/main/sites/<id>.ts`. Sign-up ids end in `-signup`, e.g. `home-depot-signup.ts`.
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
   and cookie banner) and `avant.ts` (texted code). For sign-ups, see `sephora-signup.ts`
   (dialog, email first), `royal-caribbean-signup.ts` (sign-in page link to the form) and
   `target-signup.ts` (email-first page shared by sign-in and sign-up).
3. Build and typecheck:

   ```
   ln -s ~/prequal-checker/node_modules node_modules   # in a fresh worktree, if missing
   node build.mjs && npm run typecheck
   ```

   `npx electron . --list-sites` then shows the new id.
4. Live runs only when your task allows them. Each runs in its own fresh storage with a copy of
   the saved profile, capped at about 9 minutes:

   ```
   node build.mjs && perl -e 'alarm 540; exec @ARGV' npx electron . --isolated --test-run <id> > /tmp/<id>-run.log 2>&1
   ```

   The log's first line, `ISOLATED <dir>`, names the folder with that run's page shapes (labels
   only, values redacted). `--isolated --dump-site <id>` saves the start page's fields.
5. Commit on your branch in the repo's style: one commit per site, or one per family file plus
   its sites. No co-author lines, no em dash characters.

### What the build checks

`scripts/check-sites.mjs` runs in `node build.mjs` and fails the build, naming the file, when:

- the file name isn't kebab-case, or isn't the adapter's id,
- two sites share an id,
- a sign-up's id doesn't end in `-signup`,
- the start URL isn't https, or its host is outside `allowedDomains`, or `allowedDomains` is empty,
- a file under `src/main/sites/` has a `console.log` or `DIAG` line left from exploring. Report
  progress with `ctx.log`, and never log profile values.

`tsc` (`npm run typecheck`) names a site whose default export isn't a valid adapter.

## Rules for every site (never break)

1. **Never submit during development.** Only use `--test-run`, which stops on the final button
   ("ready-to-submit"). Never run the app normally against a site, never click the final button
   yourself, and never call the site's sign-up or application API.
2. **`submit` matches only the final button**, anchored (`^...$`): the button that creates the
   account, or the prequalification's final submit. `next` matches only buttons that move
   between steps; if the final button itself says "Continue", set `next: /(?!)/`. Check what a
   button really does (the site's scripts are the reliable source). Neither may match sign-in,
   social sign-in, newsletter, checkout or membership buttons.
3. **`allowedDomains`** lists only the registrable domains the flow visits, including an auth or
   identity domain only if the flow needs it.
4. **Prequalifications are soft-pull only.** `softPullPhrases` must be wording the site really
   shows where filling starts. A hard-pull-only, invitation-only or no-prequal product gets no
   adapter.
5. **Sign-ups are free accounts only.** Never start a paid membership, subscription, card
   application or purchase. Brands sharing one account system get one adapter whose name lists
   them all, since signing up on one creates the account on all.
6. **CAPTCHAs, bot checks, email or text codes go to the user** through a hand-off. Never get
   around bot protection. If a site blocks the embedded browser outright, report it as blocked.
   Set `testRunSideEffect` when even a test run texts or emails a code, and run such a flow live
   at most once.
7. **Personal data:** never print, log, commit or screenshot profile values; don't read
   `profile.bin`; no screenshots of filled pages. The saved password goes only into real
   password boxes.
8. **An existing account counts as done.** If the profile's email already has an account, the run
   stops with "existing-account"; don't try other emails.
9. **Drop a site** (no file) if it no longer exists, has no self-serve online flow, or only offers
   a paid membership. Report why, with evidence.
10. **Profile gaps:** a question the profile can't answer is handed to the user. Don't add profile
    fields yourself; report the question's exact wording, control type and options.
