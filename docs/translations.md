# Translations: the app in nine languages

The app, its Gmail setup guide, What's new and Version history, the messages the main process
shows, and the phone web app are in English, Spanish, Simplified Chinese, Vietnamese, Tagalog,
Korean, French, Portuguese (Brazil) and Russian. English is the source: every other language's
words are keyed by the English they say (`src/shared/i18n.ts`).

## Choosing the language

The first start uses the computer's language where the app has it (its preferred languages, in
order; Chinese in Traditional characters is passed over), else English. The **Language** menu
beside **Theme** in the sidebar, and on the sign-in screen, changes it; the choice is kept in
`userData/language.json`, the window reloads in it and the menus follow. The phone app has its
own, in its settings, from the phone's language at first.

The Terms of Service and Privacy Policy stay in English, and the English is what applies: the
sign-in screen says so in the language chosen, with the policy's own In short translated beside it
(`src/shared/legalSummary.ts`, kept equal to `legal/privacy-policy.md` by `npm test`).

Left in English: the site recipes and site names (what a site says is the site's), the owner's
Admin view, the health check and the background runner's card (`translate="no"` in
`index.html`).

## Saying a string

- In the renderer and `src/shared`: `t("…")`, `tn(n, "… one", "… other")` for a count, `tf`/`tfn`
  where a value is an element, `tr(value)` for a value from a table of `mark("…")` strings.
- In the main process: `msg("…")`/`msgn(…)`. A message stays English where it is made, as it is
  logged, saved, matched and reported in English; the renderer and the phone say it in the
  language with `localize(message)`, which finds its template. In a template, `{name}` is a
  value kept as it is (a site's words, a name) and `{@name}` a message of its own, said in turn.
- Static text in `index.html` is said by `translatePage` at start.
- Only string literals: `npm test` refuses `t(variable)`, so each string can be found.
- Numbers, money, dates, times and lists go through `formatNumber`, `formatMoney`, `formatDate`,
  `formatTime` and `formatList`, in the language's way; counts take the language's plural forms.

## The catalogs

`src/shared/locales/`: `messages.ts` (the main process's, and every `msg`/`mark`), `app.ts` (the
renderer's), `gmailGuide.ts`, `releaseNotes.ts` and `phone.ts`. Each entry gives every language;
a count's gives each plural form the language has (Russian four, Chinese, Vietnamese and Korean
one).

`test/i18n.test.ts` finds every string in the source (`test/i18nKeys.ts`) and fails on one a
catalog lacks, a language an entry lacks, a placeholder dropped or added, a plural form missing,
a sentence left in English, or an entry nothing uses. A new string is added to its catalog in the
same change.

The words are plain and the same throughout: profile, sign-up, prequalification, hard pull application, quote, Needs you
(the same in a sentence as on its tab), YOLO as it is. A button a sentence names is said as the
button says it. Google Cloud's own page names stay in English in the Gmail guide, its words beside
them, as Google shows its console in the account's language.

## Fit

The sidebar is 360px wide. `test/i18nFit.test.ts` estimates each language's labels where they
can't wrap (the status chips, the section tabs, a site row's pill and buttons) and fails one that
runs past its room. Where a language's labels don't fit the English layout, the app makes room:
the tabs stack each count under its name and then go a size smaller, the status chips go three to
a row, and a waiting row's buttons take a second line.

`--snapshot <dir> --language <code>` takes the screenshots in a language and writes
`overflow.txt`: each element whose text is cut or runs past the window.

## Not yet

- Arabic, with its right-to-left layout.
- The account emails Cognito sends (the sign-up and reset codes) are in English: saying them in
  the account's language needs a Custom Message trigger in `infra/lib/auth.ts`.
