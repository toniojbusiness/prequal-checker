# Welcome offers

Many stores email a discount to a new account. With Welcome offers turned on, the app lists the
ones that came after the sign-ups it made: the store, the discount and its code, when it ends, and
when it arrived. The list opens from the **Welcome offers** button under the Sign-ups tab, in the
overview's place (`src/renderer/welcomeOffers.ts`).

## What is read, and when

It is off until the user turns it on, per profile and per computer, and needs the profile's Gmail
connected ([Gmail codes](gmail-codes.md)) and the privacy policy's version 2027-02 or later
accepted (`config/terms.json` `welcomeOffers`, `agreesToWelcome`). It uses the same read-only
access as the codes.

- **Which stores:** the sign-ups a run made the account on for the profile (its ledger says
  `account: "created"`), by category: never finance, health care, education or services, which the
  career sites are too (`NOT_STORES`). A store's senders are its `allowedDomains` and
  `emailed.from`, less any that another store lists: a parent company's address doesn't say whose
  offer it is.
- **Which emails:** those received in the 14 days from the start of the run that made the account
  (`SiteRecord.signedUpAt`; for one saved before that was kept, from 30 minutes before its run
  ended), the first 20, Spam and Trash left out. Each one's labels, sender and subject are fetched
  first, and its text only where the subject isn't about the account's security, a code, an order, a
  payment, a delivery, a booking or an application (`mayHoldOffer`).
- **When:** as it is turned on, as the list opens (an hour or more after the last check) and on
  **Check now**. Never on its own. A later check reads only what came since, and a store whose 14
  days are read is never searched again.

A check ends as the profile in use changes, and writes nothing after that.

## What counts as an offer

`src/main/gmail/welcome.ts` reads an email a sentence at a time, its pictures' descriptions too:

- **The discount**, in the email's words, where a sentence states one for joining or for a first
  order, or stands within two sentences of one that says so. A sale for everyone, free shipping on
  every order, a points program and a friend's reward are not welcome offers.
- **The code**, only where the email gives exactly one it could be. Two codes, a word in a button,
  and verification, member, ZIP and QR codes are left out.
- **The last day**, only where the email states one. A day with no year is the next such day where
  that is within 120 days of the email; "expires in 7 days" counts from the day it arrived. Two
  different days, or one counted from a purchase, are left out.

Each is shown with the sentence that states it. Nothing is guessed: what an email doesn't clearly
state isn't shown.

## Where it is kept

The offers, and the user's **Mark as used** and **Hide**, are kept with the site's record in the
site ledger (`SiteRecord.welcome`), sealed on the computer as every result is. Whether it is on, the last check, and how far each store's email was read are in `welcome-offers.bin` in
the profile's folder, sealed, on that computer alone, with the Gmail account only as a salted hash.

A backup never holds them, not even sealed: nothing from the user's email reaches OneProfile. The
sync is given each ledger without them (`syncedProfiles`, `withoutWelcome`) and puts them back as it
writes a merge (`updateSynced`, `withWelcomeOf`), so finding one uploads nothing; and `sealBackup`
takes them out again as the last step before an upload. Each computer finds its own once turned on
there, in the profile's mailbox. Where a restore or an import replaces a profile, its stores' emails
are read again at the next check (`readWelcomeAgain`).

The move file carries the ledger whole, offers included, with no change of format: it is locked
with the user's passphrase, and the user carries it, never OneProfile's servers.

Nothing of an email, no offer and no count is sent to the backend, told to a paired phone or
logged (a problem report carries the logs); `test/welcomeOffers.test.ts` checks each.

## The list

The soonest to end first, then those that state no day, the newest first. Used, ended and hidden
ones are folded away. **Open store** opens the store's own home page from its site file, never a
link from an email. The app uses no code and buys nothing.
