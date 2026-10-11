# Gmail codes

Many sign-ups email a code or a link that finishes the account. With Gmail connected, a run reads
it from your inbox and types the code into the site's code box (or opens the link in the panel)
instead of handing that step to you. Without it, or when nothing arrives, the step goes to you as
before, and the hand-off says why.

The app reads Gmail with your own Google Cloud OAuth client, so no one else's app ever gets access
to your mail. Setting it up takes about ten minutes, once.

## 1. Create the Google Cloud project

1. Open <https://console.cloud.google.com/> and sign in with the Gmail account the sign-ups use.
2. In the project picker at the top, choose **New project**, name it (for example
   "Prequal Checker") and click **Create**. Make sure the new project is selected.

## 2. Enable the Gmail API

1. Go to **APIs & Services > Library** (or <https://console.cloud.google.com/apis/library>).
2. Search for **Gmail API**, open it and click **Enable**.

## 3. Configure the consent screen, in testing mode

1. Go to **APIs & Services > OAuth consent screen** (in newer consoles, **Google Auth Platform**)
   and click **Get started** if asked.
2. **App information:** app name "Prequal Checker", and your own address as the user support
   email.
3. **Audience:** choose **External**. Leave the publishing status as **Testing**: don't publish
   the app.
4. **Contact information:** your own address. Agree to the user data policy and click **Create**.
5. Under **Audience > Test users**, click **Add users** and add your own Gmail address. Only test
   users can sign in to an app in testing mode.
6. Under **Data access**, click **Add or remove scopes**, tick
   `https://www.googleapis.com/auth/gmail.readonly` ("View your email messages and settings") and
   save. It is the only scope the app ever asks for: it can't send, change or delete mail.

## 4. Create the Desktop OAuth client

1. Go to **APIs & Services > Credentials** (or **Google Auth Platform > Clients**) and choose
   **Create credentials > OAuth client ID** (or **Create client**).
2. **Application type:** **Desktop app**. Name it "Prequal Checker" and click **Create**.
3. Copy the **Client ID** (it ends in `.apps.googleusercontent.com`) and the **Client secret**
   (it starts with `GOCSPX-`). The secret can be shown again from the client's page.

## 5. Connect Gmail in the app

1. In the sidebar's **Gmail codes** card, click **Set up**, paste the client ID and the client
   secret, and click **Save**.
2. Click **Connect**. Google's sign-in opens in your browser. Choose your Gmail account.
3. Google warns that it "hasn't verified this app": that is your own app in testing mode. Click
   **Continue**, allow **View your email messages and settings**, and continue.
4. The browser says you can close the tab, and the card folds to one row: your address and
   **Connected**. **Manage** opens it again, for **Edit client** and **Disconnect**.

**Disconnect** revokes the app's access with Google and forgets it; the client stays saved, so
connecting again is one click. You can also remove the access at
<https://myaccount.google.com/connections>.

An app in testing mode gets sign-ins that last 7 days. Once one has expired, the card shows
**Not connected** again (a run that needed it says so in its hand-off): click **Connect** again.

## What the app reads, and keeps

- **Only the running site's email.** A site lists who sends its email (`emailed.from` in its site
  file), and a run searches only for messages from those senders received since the run started,
  and at most the last 3 minutes before the code step, e.g.
  `from:costco.com after:1767225540`. Each message's sender and time are checked again before it
  is read.
- **Only for a few minutes.** A run waits up to 3 minutes for the email, checking every 5 seconds.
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
