# Gmail codes

Many sign-ups email a code or a link that finishes the account. With Gmail connected, a run reads
it from your inbox and types the code into the site's code box (or opens the link in the panel)
instead of handing that step to you. Without it, or when nothing arrives, the step goes to you as
before, and the hand-off says why.

The app reads Gmail with your own Google Cloud OAuth client, so no one else's app ever gets access
to your mail. Setting it up takes about ten minutes, once, and needs no billing.

**One app for every profile.** Make the Google Cloud project and its client once, signed in to
Google Cloud with one Google account (any of yours) for every step. That one app serves all your
profiles: add each profile's Gmail to it as a test user (step 3), and then each profile connects
its own Gmail (step 5). The client ID and secret are pasted once; a profile made later, or one
that had none, uses the same client.

The app walks through it too: **Set up** on the sidebar's **Gmail codes** card (or **How do I set
this up?** once a client is saved) opens a guide, one step at a time, whose buttons open each
Google Cloud page below in your browser. The guide's steps and wording are in
`src/renderer/gmailGuide.ts` and its links in `src/shared/gmailClient.ts`; keep this page in step
with them.

## 1. Create the Google Cloud project

1. Open <https://console.cloud.google.com/projectcreate> and sign in with one Google account, your
   own Gmail say. Keep using it for every step here. If Google asks, agree to its terms of service.
2. For **Project name**, type "OneProfile". Leave **Location** as it is, and click **Create**.
3. Check that the project picker at the top of the page says OneProfile. You don't need billing or
   a free trial; if Google offers one, close it.

## 2. Enable the Gmail API

1. Open <https://console.cloud.google.com/apis/library/gmail.googleapis.com> (**APIs & Services >
   Library**, then search for **Gmail API**).
2. Check that the project picker says OneProfile and click **Enable**. If it says **Manage**, it's
   on already.

## 3. Configure the consent screen, in testing mode, with each profile's Gmail as a test user

1. Open <https://console.cloud.google.com/auth/overview> (**Google Auth Platform**; in older
   consoles, **APIs & Services > OAuth consent screen**) and click **Get started**. An overview page
   instead means this part is done already.
2. **App information:** app name "OneProfile", and your own address as the user support email.
3. **Audience:** choose **External**.
4. **Contact information:** your own address. Agree to the user data policy, then **Continue** and
   **Create**.
5. On <https://console.cloud.google.com/auth/audience> (**Audience**), leave the publishing status
   as **Testing**: don't publish the app. Under **Test users**, click **Add users**, add the Gmail
   address of each profile whose codes the app should read (the guide lists your profiles'
   addresses) and save. Only test users can sign in to an app in testing mode: any other Gmail
   gets "Access blocked: OneProfile has not completed the Google verification process". Add a
   profile made later here too.
6. On <https://console.cloud.google.com/auth/scopes> (**Data access**), click **Add or remove
   scopes**, filter for `gmail.readonly`, tick `https://www.googleapis.com/auth/gmail.readonly`
   ("View your email messages and settings"), click **Update** and then **Save**. It is the only
   scope the app ever asks for: it can't send, change or delete mail.

## 4. Create the Desktop OAuth client

1. Open <https://console.cloud.google.com/auth/clients/create> (**Google Auth Platform > Clients >
   Create client**, or **APIs & Services > Credentials > Create credentials > OAuth client ID**).
2. **Application type:** **Desktop app**. Name it "OneProfile" and click **Create**.
3. Keep the box that shows the **Client ID** (it ends in `.apps.googleusercontent.com`) and the
   **Client secret** (it starts with `GOCSPX-`) open for the next step. Closed it? Open the client
   on <https://console.cloud.google.com/auth/clients>; if its secret is hidden, **Add secret** makes
   a new one.

## 5. Connect each profile's Gmail in the app

1. Paste the client ID and the client secret, each copied with the copy button next to it (the
   guide's button opens <https://console.cloud.google.com/auth/clients>), and click **Save**. The
   app explains a pasted mistake (the secret in the ID's box, a cut-off ID) before anything is
   saved. Your other profiles use the same client: it is pasted once.
2. Click **Connect**. Google's sign-in opens in your browser at its account chooser, the address
   the profile signs up with named to Google (`login_hint`): choose that Gmail, or **Use another
   account** to sign in to it. The app always asks for the chooser (`prompt=select_account`): a
   browser signed in to one Google account (the one Google Cloud was set up with, say) would
   otherwise connect that one without asking, and every profile would read the same Gmail.
3. Google warns that it "hasn't verified this app": that is expected, it is your own app in testing
   mode. Click **Continue**, allow **View your email messages and settings**, and continue.
4. The browser says you can close the tab, and the card folds to one row: your address and
   **Connected**. **Manage** opens it again, for **Edit client** and **Disconnect**.
5. With several profiles, the card lists **Each profile's Gmail**: the Gmail each one reads, or
   what it needs, with **Connect** (or **Reconnect**, or **Connect another**) by each other
   profile, which signs that profile in without switching to it.

**Disconnect** revokes the app's access with Google and forgets it; the client stays saved, so
connecting again is one click. You can also remove the access at
<https://myaccount.google.com/connections>. Google ends a Gmail's access to an app all at once, so
where another profile here reads the same Gmail through the same app, Disconnect (and deleting
the profile) only forgets it here, and that profile keeps reading.

**A Gmail that isn't the profile's address.** Sites email the address the profile signs up with.
Where the Gmail connected isn't that address's inbox (compared in any case, without a `+tag`, and
in gmail.com without dots), the card says so, unfolded, with the pill **Check Gmail**, and offers
**Connect another**; the profile's row in the list says so too. A run whose code didn't come
then says the email went to another inbox, and that is never counted as its platform sending no
code (the code quotas below). An address that forwards to the connected Gmail still works: **Its
mail forwards here** says so, and the warning goes until the address or the Gmail changes.

**Testing mode's 7 days.** An app in testing mode gets sign-ins that last 7 days. Once Google has
ended one, the card says so (pill **Reconnect**, and the Gmail it was), a run that needed it says
so in its hand-off, and **Reconnect Gmail** goes straight back to Google's sign-in for it.

## Troubleshooting

- **"Access blocked", or the app "has not completed the Google verification process":** the
  Gmail signed in isn't a test user. Add it under **Audience > Test users** (each profile's Gmail
  needs adding), then **Cancel** the sign-in in the app and **Connect** again. The card says this
  while a sign-in waits.
- **The wrong Gmail was connected:** the card says so where it isn't the profile's address. Click
  **Connect another** and choose the right one, or "Use another account".
- **"Gmail access wasn't allowed", or reading mail isn't offered:** allow "View your email messages
  and settings". If it isn't offered, add the `gmail.readonly` scope under **Data access**.
- **"invalid_client", or the client wasn't found:** the ID or secret wasn't copied whole; paste
  both again from the **Clients** page.
- **Codes don't arrive:** check that the card lists the profile's own Gmail. The app looks in Spam
  too, and waits 45 seconds for each code; a YOLO run looks once more at its end for those that came
  later.
- **It worked, then stopped about a week later:** the 7-day testing-mode limit. Click **Reconnect
  Gmail**.

## What the app reads, and keeps

- **Only the running site's email** (the inbox cleanup, below, and [Welcome offers](welcome-offers.md),
  each once turned on, read more). A site lists who sends its email (`emailed.from` in its site
  file), and a run searches only for messages from those senders received since the run started,
  and at most the last 3 minutes before the code step, e.g.
  `from:costco.com after:1767225540`. Each message's sender and time are checked again before it
  is read.
- **Only for a short while.** A run waits up to 45 seconds for the email, checking every 2 seconds
  (less often for a while when Gmail says it is asked too often).
  You can type the code in the panel yourself meanwhile, which ends the wait. At its end, a YOLO
  run looks once more for each site it left under Needs you as its email didn't come in time,
  searching from when that site's sign-up was sent: a link that came is opened, and a site whose
  code came is run once more.
- **Nothing is kept** (but the discounts Welcome offers lists, once turned on). The code is typed into the site's code box and dropped; a link is opened
  in the panel, only on the site's own domain. Email bodies, subjects and codes are never logged,
  saved or shown in the activity list.
- **Encrypted access.** The client ID and secret and Gmail's refresh token are stored encrypted
  with the operating system's key, as the profile is (`gmail.bin` in the profile's folder in the
  app's data folder), never in plain text. The short-lived access token is kept only in memory.
- **One Gmail per profile.** Each saved profile connects its own Gmail, and a run reads only the
  Gmail of its own profile, also with several profiles in one run. A profile added later, or one
  with no client saved, uses the same OAuth client, not connected: click **Connect** by it in the
  card's list, or with it in use. Deleting a profile revokes its access, unless a profile staying
  reads the same Gmail.
- **Never in test runs.** `--test-run` and `--test-yolo` never read Gmail: typing a code there
  would create the account a test run must not create.

## Adding a site's email

A sign-up whose site emails a code or link declares it on its adapter (see `EmailedCode` and
`EmailedLink` in `src/main/adapters/types.ts`):

```ts
// A code: the global code check, or a site blocker marked `emailed: true`, finds its box.
emailed: { from: ["example.com"], confirm: /^verify code$/i },
// A link, opened once the create button has been clicked; its domain must be in allowedDomains.
emailed: { from: ["example.com"], link: "example.com" },
```

`from` lists sender addresses or domains (a domain takes its subdomains). `code` replaces the
default pattern (4 to 8 digits near "code" or "verification"); `confirm` names the button that
sends a typed code in where nothing else clicks it (where the page doesn't show it, the code is
sent as on a step with none declared); `linkPattern` picks a link the default
wording ("verify", "confirm", "activate") misses. Leave the declaration off when the sender isn't
known: the step then goes to the user as before.

A code step of its own (not a code box among a create form's other boxes, which goes in with
them) that still shows a moment after the code is typed is sent with its form's button ("Verify",
"Submit", "Continue"), else with Enter in the box. The code counts as taken only once the step has
gone: its box gone or locked, and no code box left on screen. A box holding the typed code is no
sign of that. A step that stays goes to the user, and a sign-up whose code step still shows after
its create button is never counted as sent unless the page says the account is made.

## How many codes a platform sends

A platform can stop emailing an address codes after a few: Shopify sends one address about five
sign-in codes, across all its stores, then none for hours, and each code asked for meanwhile can
keep it refusing longer. So every run that reaches a site's code step records it, by the site's
platform (see "A platform" in [Adding a site](adding-a-site.md)) and the address filled in, in
`code-quotas.bin` in the app's userData folder, encrypted with the computer's key as the profiles
are: the address only as a salted hash, and whether
the code reached Gmail, never came, or couldn't be told (a test run, Gmail not connected). An
`--isolated` run records it there too.

A YOLO run, or a pass over Needs you, then leaves a site whose platform won't send the address
another code yet, shows it as waiting with why, and runs the next site on another platform in its
place, so the site has its turn if the platform sends codes again while others still run. A run
never waits for a platform: once only such sites are left and none is running, it ends (after its
late emails and its failed sites' one more run, as at any end), leaving them queued, and its
summary says how many are left for the next run and why, with each platform's limit and when its
sites can run again (`YoloRun.leftFor`, `src/main/yoloQueue.ts`). They are not failed and not
under Needs you: the next run takes them, a scheduled run's at its next time, or **Continue**
does. The same holds for a platform that limits new accounts (BigCommerce, Koala) or refuses them
for a while (CampusHub). The confirmation says which sites may be left so. A run charged on
OneProfile Run that starts no site at all is refunded. A single Run goes ahead, saying its code
may not come.

- **Known limits** (`KNOWN_LIMITS` in `src/main/codeQuota.ts`): Shopify, 4 codes per address per
  65 minutes (it sends 5, but the 5th of a quick run of them was answered "Page temporarily
  unavailable"), and 3 hours after a code that never came.
- **Learned limits**: on any other platform, a code Gmail was read for and never came pauses the
  platform for that address for 3 hours, doubling with each further refusal to 24 hours, and the
  codes that came in the hours before it become the platform's limit per 65 minutes, for every
  address, only ever lowered.

## Inbox cleanup

Sign-ups bring marketing email. With Gmail connected, the sidebar's **Inbox cleanup** card (under
**Gmail codes**) unsubscribes the profile from it, once it is turned on: **Clean up now**, and,
with **Also after each scheduled run** ticked, after each scheduled run's sites for that profile,
while it is still in use. It is off until the user turns it on, and each profile has its own.

- **Which sites:** the sign-ups a run made the account on for the profile in use (its site ledger
  says `account: "created"`), never one the profile had already. A site's senders are its
  `allowedDomains` and `emailed.from`, less a platform's that more than five sites list (Shopify's
  `shop.app` and `shopifyemail.com`, Workday's): those send for every store on the platform, not
  this one. Only email received from an hour before the site's run ended counts.
- **Which emails:** a site's 10 newest, Spam and Trash left out (unsubscribing by spam tells its
  sender the address reads it), and of them only their labels and headers (From, Subject,
  List-Unsubscribe, List-Unsubscribe-Post) are fetched. One is unsubscribed by only where it is
  marketing (`marketingEmail` in `src/main/gmail/extract.ts`): Gmail files it under Promotions or
  it has a List-Unsubscribe header, it isn't in Gmail's Updates (receipts, bills, notices), and its
  subject isn't about the account, its password or security, a code or link, a welcome, an order,
  a receipt, shipping, a bill, a booking, or an application and its result. An email that is any of
  these is never used, whatever it offers; the sender's next marketing email is.
- **How:** once per sender address, by its newest marketing email (`src/main/inboxCleanup.ts`):
  RFC 8058's one-click POST to its List-Unsubscribe https address where it offers that, with no
  cookies; else that address's page, or where the header has none, the body's unsubscribe link (the
  only time a body is read, and then dropped), opened in a hidden window in browser storage of its
  own, in memory and emptied after each page (`src/main/unsubscribe.ts`). The page counts only once
  it says the unsubscribe went through; it may have one confirm button clicked ("Unsubscribe",
  "Confirm"). A page that asks to sign in, or for more than that one click, is left to the user, and
  so is a sender whose emails unsubscribe only by sending one (a mailto address): the access is
  read-only, so the app can't send it, and Gmail's own Unsubscribe beside the sender's name does it
  in a click. Each unsubscribe is a second apart.
- **Again later:** a sender unsubscribed from, or left to the user, is never tried again. One that
  failed (its sender didn't answer, its address had expired, its page didn't load) is tried by the
  next cleanup a day or more later, three times in all.
- **What is kept:** in `inbox-cleanup.bin` in the profile's folder, sealed with the operating
  system's key as the profile is: whether the cleanup is on, and for the Gmail account connected
  (known only by its address's salted hash, so another account starts afresh), each sender's
  domain, the site, how it went and when, the address itself only as a salted hash; and the last
  cleanup's counts. No address, link, subject or text of any email is kept or logged.
- **What it never does:** no email is changed, moved, labelled or deleted. Filing marketing under a
  label and archiving it needs the `gmail.modify` scope, which can change mail. It is a restricted
  scope, as `gmail.readonly` is: an app published for anyone to use needs Google's verification of
  it, with a yearly independent security assessment (CASA), and each user's own client in testing
  mode would need it added under **Data access** and Gmail connected again. The app asks for
  `gmail.readonly` alone, so the cleanup only unsubscribes.

`--unsubscribe <domain> --since <ISO time>` unsubscribes the same way from one sender's newest
email since then, for the owner's checks, and prints only how it went.
