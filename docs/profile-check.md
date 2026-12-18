# Profile check: what a profile is missing, before a run

Most sites a run leaves under Needs you wait for something the profile could have had: an SSN, a
password, an answer to a question the site asked last time. The Profile check says so before the
run starts, and takes the user to the box to fill in.

## Where it shows

- **The YOLO confirmation**, under what the run does: one line for each of the run's profiles with
  something missing, "3 details are missing. 41 sites would stop and wait for you." It opens the
  list: each detail, how many of this run's sites need it, and **Fix**, which opens the profile
  editor at that box, or at the question under Site questions. A profile that isn't the one in use
  is put in use first, as the profile menu does. Nothing shows where nothing is missing.
- **The profile card**, under the summary: the same line and list, for every site the profile in
  use has left to run.

It advises and never blocks: Start stays as it is. A Continue of a run shows none, as its sites
are the ones it had left, not the section's.

## What it knows, without loading a site

`src/main/profileCheck.ts checkProfile`, from four sources, each a fact the app already has:

1. **The app's own check of a saved profile** (`validateProfile`), which every run starts with: a
   profile it turns down (one saved before a required detail existed, or moved from an older
   version) runs no site, so every site of the run counts. Each detail is tried alone in a made-up
   person's place, so the check is the app's own and can't drift from it.
2. **What a site's kind says for certain.** A prequalification and a hard pull application run on
   the SSN and date of birth (a YOLO run sets one aside unloaded without the SSN), and take the
   phone and address a credit file is found by; a quote is priced by ZIP code; a sign-up types a
   saved account password, the one saved for that site or the first of the four. For these, a
   value in a shape US sites turn down counts too: a phone number or ZIP code that isn't a US one,
   a state that is no USPS code, an SSN no one is issued, a date of birth under 18.
3. **The profile's site questions** a run of the site asked that are still unanswered, or whose
   saved answer the site turned down. One only listed ahead of time isn't counted: a run asks it
   only where the profile's own answer doesn't fit.
4. **The profile's own past results.** A site its ledger has under Needs you for a question keeps
   the reason, which names what the profile had no answer for. Each name is read with the filler's
   own questions (`adapters/questions.ts`) and counted while the profile still has nothing for it:
   the SSN or date of birth a sign-up asked for, a username, a gender, a pet's breed. Where a
   site's password rule fitted none of the saved passwords, the first kind of password not saved
   yet whose shape the rule would take.

## What it can't know

- **Which boxes a site it hasn't run has.** A site's recipe is code that reads the page as it
  finds it, not a list of fields, so a sign-up's optional details (a birthday, a gender, a
  username) are known only once a run of it stopped for one. A first run of a section can still
  leave sites under Needs you for those.
- **Which ID a sign-up that asks for a government ID takes** (`asks: ["government-id"]`): an SSN,
  a driver's license or a passport number.
- **What a site's own checks refuse**: a phone number it already has an account for, an address
  its lookup doesn't know. Only shapes every US site refuses are counted.
- **Bot checks, emailed codes and final steps to review**: the other Needs you groups aren't the
  profile's to fix.

## Where the values stay

The check runs in the main process, on this computer, on the profile as saved. It reads values to
judge them and says only which detail and how many sites (`src/shared/profileCheck.ts`): no value
reaches the sidebar, nothing is logged, and nothing is sent to the server.
