# Moving to a new computer

Your profiles are kept on the computer, encrypted with that computer's own key (the Mac's
Keychain, Windows' DPAPI), and shown only to the OneProfile account they belong to. Nothing of
them is on OneProfile's servers, so a new computer starts with one empty profile. To bring yours
over, export them into one file on the old computer and import it on the new one. The file never
leaves your hands: you carry it yourself.

## What the file holds

- Every profile of the account signed in, by name.
- Each profile's details, its passwords, saved site passwords and Site questions answers.
- Each profile's site outcomes: which sites have accounts, which are done, and which you left out.

It does **not** hold your Gmail connection or Google client, your YOLO history, test-mode
outcomes, or anything about the computer or your sign-in. Connect Gmail again on the new computer.

The file is locked with a passphrase you choose (at least 12 characters). OneProfile never saves
the passphrase: without it the file can't be opened, by you or anyone else. A key is made from
it with scrypt, and the profiles are sealed with AES-256-GCM, so a file with any byte changed
won't open either.

## On the old computer: Export

1. Open OneProfile, signed in to your account.
2. In the **Profile** card, open the profile menu (the profile's name) and choose **Export
   profiles to a file…**.
3. Type a passphrase, then type it again. The hint under it says how hard it is to guess: four
   or more words that don't go together are strong. Write it down somewhere apart from the file.
4. Click **Export…** and choose where to save the `.oneprofile` file.
5. Carry the file to the new computer: a USB stick, AirDrop, or an email to yourself. Delete it
   from wherever you carried it once it is imported.

## On the new computer: Import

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
