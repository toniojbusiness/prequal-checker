# Gmail codes

Many sign-ups email a code or a link that finishes the account. With Gmail connected, a run reads
it from your inbox and types the code into the site's code box (or opens the link in the panel)
instead of handing that step to you. Without it, or when nothing arrives, the step goes to you as
before, and the hand-off says why.

The app reads Gmail with your own Google Cloud OAuth client, so no one else's app ever gets access
to your mail. Setting it up takes about ten minutes, once, and needs no billing.

The app walks through it too: **Set up** on the sidebar's **Gmail codes** card (or **How do I set
this up?** once a client is saved) opens a guide, one step at a time, whose buttons open each
Google Cloud page below in your browser. The guide's steps and wording are in
`src/renderer/gmailGuide.ts` and its links in `src/shared/gmailClient.ts`; keep this page in step
with them.

## 1. Create the Google Cloud project

1. Open <https://console.cloud.google.com/projectcreate> and sign in with the Gmail account the
   sign-ups use. If Google asks, agree to its terms of service.
2. For **Project name**, type "OneProfile". Leave **Location** as it is, and click **Create**.
3. Check that the project picker at the top of the page says OneProfile. You don't need billing or
   a free trial; if Google offers one, close it.

## 2. Enable the Gmail API

1. Open <https://console.cloud.google.com/apis/library/gmail.googleapis.com> (**APIs & Services >
   Library**, then search for **Gmail API**).
2. Check that the project picker says OneProfile and click **Enable**. If it says **Manage**, it's
   on already.

## 3. Configure the consent screen, in testing mode

1. Open <https://console.cloud.google.com/auth/overview> (**Google Auth Platform**; in older
   consoles, **APIs & Services > OAuth consent screen**) and click **Get started**. An overview page
   instead means this part is done already.
2. **App information:** app name "OneProfile", and your own address as the user support email.
3. **Audience:** choose **External**.
4. **Contact information:** your own address. Agree to the user data policy, then **Continue** and
   **Create**.
5. On <https://console.cloud.google.com/auth/audience> (**Audience**), leave the publishing status
   as **Testing**: don't publish the app. Under **Test users**, click **Add users**, add the Gmail
   address the sign-ups use and save. Only test users can sign in to an app in testing mode.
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

## 5. Connect Gmail in the app

1. Paste the client ID and the client secret, each copied with the copy button next to it, and
   click **Save**. The app explains a pasted mistake (the secret in the ID's box, a cut-off ID)
   before anything is saved.
2. Click **Connect**. Google's sign-in opens in your browser. Choose the account you added as a
   test user.
3. Google warns that it "hasn't verified this app": that is expected, it is your own app in testing
   mode. Click **Continue**, allow **View your email messages and settings**, and continue.
4. The browser says you can close the tab, and the card folds to one row: your address and
   **Connected**. **Manage** opens it again, for **Edit client** and **Disconnect**.

**Disconnect** revokes the app's access with Google and forgets it; the client stays saved, so
connecting again is one click. You can also remove the access at
<https://myaccount.google.com/connections>.

An app in testing mode gets sign-ins that last 7 days. Once one has expired, the card shows
**Not connected** again (a run that needed it says so in its hand-off): click **Connect** again.

## Troubleshooting

- **"Access blocked", or the app "has not completed the Google verification process":** the
  account signed in isn't a test user. Add it under **Audience > Test users**, or sign in with the
  account you added.
- **The wrong account was connected:** **Manage**, **Disconnect**, then **Connect** again and
  choose "Use another account".
- **"Gmail access wasn't allowed", or reading mail isn't offered:** allow "View your email messages
  and settings". If it isn't offered, add the `gmail.readonly` scope under **Data access**.
- **"invalid_client", or the client wasn't found:** the ID or secret wasn't copied whole; paste
  both again.
- **Codes don't arrive:** the app looks in Spam too. Check that the site's email reached this
  Gmail account, and that the profile uses this address.
- **It worked, then stopped about a week later:** the 7-day testing-mode limit. Click **Connect**.

## What the app reads, and keeps

- **Only the running site's email.** A site lists who sends its email (`emailed.from` in its site
  file), and a run searches only for messages from those senders received since the run started,
  and at most the last 3 minutes before the code step, e.g.
  `from:costco.com after:1767225540`. Each message's sender and time are checked again before it
  is read.
- **Only for a few minutes.** A run waits up to 3 minutes for the email, checking every 2 seconds
  (less often for a while when Gmail says it is asked too often).
  You can type the code in the panel yourself meanwhile, which ends the wait.
- **Nothing is kept.** The code is typed into the site's code box and dropped; a link is opened
  in the panel, only on the site's own domain. Email bodies, subjects and codes are never logged,
  saved or shown in the activity list.
- **Encrypted access.** The client ID and secret and Gmail's refresh token are stored encrypted
  with the operating system's key, as the profile is (`gmail.bin` in the profile's folder in the
  app's data folder), never in plain text. The short-lived access token is kept only in memory.
- **One Gmail per profile.** Each saved profile connects its own Gmail, and a run reads only the
  Gmail of the profile in use. A profile added later starts with the same OAuth client, not
  connected: click **Connect** with that profile in use. Deleting a profile revokes its access.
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
sends a typed code in where nothing else clicks it; `linkPattern` picks a link the default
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
place. Once only such sites are left, it waits until the first platform sends codes again (only
Stop ends that wait early) and goes on; the confirmation says how many will wait. A single Run
goes ahead, saying its code may not come.

- **Known limits** (`KNOWN_LIMITS` in `src/main/codeQuota.ts`): Shopify, 4 codes per address per
  65 minutes (it sends 5, but the 5th of a quick run of them was answered "Page temporarily
  unavailable"), and 3 hours after a code that never came.
- **Learned limits**: on any other platform, a code Gmail was read for and never came pauses the
  platform for that address for 3 hours, doubling with each further refusal to 24 hours, and the
  codes that came in the hours before it become the platform's limit per 65 minutes, for every
  address, only ever lowered.
