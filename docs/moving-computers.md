# Moving to a new computer

Your profiles are kept on the computer, encrypted with that computer's own key (the Mac's
Keychain, Windows' DPAPI), and shown only to the OneProfile account they belong to. A new computer
starts with one empty profile. There are two ways to bring yours over:

- **Backup** (below): your profiles backed up to OneProfile, encrypted on your computer with a
  passphrase only you know, kept in sync on your account's computers, and restored on a new one
  after you sign in. It also protects against a lost or broken computer.
- **The move file**: export them into one file on the old computer and import it on the new one.
  The file never leaves your hands: you carry it yourself. Nothing reaches OneProfile's servers.

## Backup

Backup is off until you turn it on. Once on, your profiles are backed up whenever they change and
kept in sync on every computer of your account (the plan's computers).

### What it holds, and who can read it

The same as the move file (below), but for welcome offers: every profile's details, passwords,
saved site passwords, Site questions answers and site outcomes, by name. Not your Gmail connection,
YOLO history, test-mode outcomes or anything about the computer: connect Gmail on each computer.
Nor your welcome offers, as nothing from your email reaches OneProfile: each computer finds them
in your Gmail.

It is encrypted on your computer before it is sent, with a key made from a **backup passphrase**
you choose (at least 12 characters), the move file's way: scrypt makes the key, AES-256-GCM seals
the profiles. OneProfile keeps only the encrypted bytes and never has the passphrase or the key,
so no one can read your backup without the passphrase, OneProfile included. **If you forget the
passphrase, the backup can't be restored, by you or by OneProfile.** Write it down and keep it
somewhere safe. Each computer keeps the key it made, encrypted with its own key as the profiles
are, so you type the passphrase once a computer, never for each backup.

### Turning it on

1. In the **Profile** card, under the profile menu, the line says **Not backed up**: click **Turn
   on backup** (or open the profile menu and choose **Back up to OneProfile…**).
2. Type a passphrase, then type it again. The hint under it says how hard it is to guess.
3. Tick **I understand that without the passphrase the backup is lost**, and click **Turn on
   backup**. The line then says **Backed up just now**.

From then on every change is backed up within a minute or so (a long YOLO run's outcomes every
few minutes), and **Backup… > Back up now** backs up at once.

### On a new or second computer: Restore

1. Install OneProfile and sign in to the same account. The Profile card says **Your account has a
   backup**: click **Restore it here**.
2. Type the backup passphrase and click **Open**. A wrong passphrase says so, and nothing changes.
3. The backup's profiles are listed with what each carries. A profile of the same name as one on
   this computer can be kept beside it ("Sam 2") or **replace** it. A new computer's empty profile
   goes, as nothing was saved in it. A tester's limit is said as the import's is.
4. Click **Restore**. The profiles are here at once, and this computer keeps them in sync from then
   on; its own profiles are backed up too. Connect Gmail for each profile here.

### Keeping in sync

Each computer backs up its changes and takes the others' as it opens, every few minutes, and as
you come back to its window. A change made on one computer reaches the others; a profile added or
deleted on one is added or deleted on the others (the Activity log says which).

If a profile is changed on two computers before they sync (say both were offline), nothing is
lost: each site's outcomes are merged, and if its details were changed on both, both versions are
kept. The profile keeps this computer's changes and a copy named for the other computer ("Sam
(Work PC)") has the other's. The Profile card asks which to keep, on every computer until one of
them chooses: **Keep Sam**, **Keep Sam (Work PC)** (its details and outcomes become Sam's) or
**Keep both**. A profile deleted on one computer but changed on another is kept.

### Earlier backups, stopping, and deleting

- **Backup… > Restore an earlier backup…** lists the backups kept (each kept 30 days after a newer
  one replaces it). Open one to bring back any of its profiles, beside this computer's or in place
  of one; your next backup keeps them.
- **Stop backing up on this computer** stops this computer only; the backup stays for your other
  computers and can be restored here again.
- **Delete backup…** deletes it from OneProfile's servers for good, every earlier backup too. Your
  other computers stop backing up and say so; every computer keeps its profiles. Deleting your
  OneProfile account (the Account card's **Delete account**) deletes it too.
- Forgot the passphrase? **Restore it here > Forgot the passphrase?** deletes the old backup and
  starts a new one from this computer's profiles, with a new passphrase: type it on your other
  computers to keep them in sync.

## The move file

### What the file holds

- Every profile of the account signed in, by name.
- Each profile's details, its passwords, saved site passwords and Site questions answers.
- Each profile's site outcomes: which sites have accounts, which are done, and which you left out; and its
  [welcome offers](welcome-offers.md).

It does **not** hold your Gmail connection or Google client, your YOLO history, test-mode
outcomes, or anything about the computer or your sign-in. Connect Gmail again on the new computer.

The file is locked with a passphrase you choose (at least 12 characters). OneProfile never saves
the passphrase: without it the file can't be opened, by you or anyone else. A key is made from
it with scrypt, and the profiles are sealed with AES-256-GCM, so a file with any byte changed
won't open either.

### On the old computer: Export

1. Open OneProfile, signed in to your account.
2. In the **Profile** card, open the profile menu (the profile's name) and choose **Export
   profiles to a file…**.
3. Type a passphrase, then type it again. The hint under it says how hard it is to guess: four
   or more words that don't go together are strong. Write it down somewhere apart from the file.
4. Click **Export…** and choose where to save the `.oneprofile` file.
5. Carry the file to the new computer: a USB stick, AirDrop, or an email to yourself. Delete it
   from wherever you carried it once it is imported.

### On the new computer: Import

1. Install OneProfile and sign in to the same account. It opens with one empty profile.
2. In the **Profile** card, open the profile menu and choose **Import profiles from a file…**,
   then pick the `.oneprofile` file.
3. Type the passphrase you exported it with and click **Open**. A wrong passphrase, or a file that
   was changed, says so, and nothing is imported.
4. The preview lists the file's profiles, each with what it carries. Untick any to leave out.
   - The new computer's empty profile goes, as nothing was saved in it.
   - A profile with the same name as one already on this computer can be kept beside it (the
     imported one gets a number, "Sam 2") or **replace** it: its details and site outcomes become
     the file's, and its Gmail connection on this computer stays.
   - A tester's profile limit is said under the list (2 people; every plan, and the free trial,
     allows any number). Choices past it can't be imported: leave some out, or replace a profile.
5. Click **Import**. The profiles are there at once, encrypted with this computer's key.
6. Connect Gmail for each profile (the **Gmail codes** card), as on the first computer.

The same file can be imported again later; nothing is overwritten unless you choose Replace.
