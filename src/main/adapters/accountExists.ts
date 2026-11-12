/**
 * Sign-ups only: what a site says, in reply to a form or beside it, that means the email already
 * has an account there, so there is none to create (the step filler's "existing-account"). Its
 * own wordings, from real runs: Urban Outfitters' "Looks like you already have an account!", Free
 * People's "It looks like you already have an account with us!", PetSmart's "An account already
 * exists with this email address.", Costa's "This email address appears to be associated with an
 * existing account.", Universal's "An account with that user id already exists", Dell's "The
 * email address you have entered is already registered with Dell.", Black Bear Diner's "The email
 * has already been taken.", Papa Murphy's "There's already an account associated with this email
 * address or phone number.", Furniture Row's "A user already exists with the given Username and
 * Email.", Parking Access's "Email address already exists.", D&B Supply's "A customer with the
 * same email address already exists", Xponential's studios' "Email is already associated with
 * this studio", EnergySage's "User with email <address> already exists", a ticket office's
 * 'User "<address>" already exists in the system.', Intimina's "THE EMAIL ADDRESS <address> IS
 * ALREADY TAKEN.", Schiller's "We already have an account on file for that email address" and
 * AllYouPlay's "Looks like you have an account in the system already"; and the platforms'
 * ("There is already an account with this email address.", "An account is already registered
 * with your email address.", WooCommerce's current "An account is already registered with
 * <address>. Please log in or use a different email address.", "An account with the given email
 * already exists.", "Sorry, that email address is already used!"). An address in the words is the
 * address itself, or <email> once redacted.
 *
 * Never a create form's "Already have an account? Sign in" link, nor "Do you already have an
 * account with us?", nor a username someone else took ("The username sam is already taken").
 */
export const EMAIL_HAS_ACCOUNT = new RegExp([
  String.raw`\b(looks|seems) like you already have an account\b`,
  String.raw`\bit (looks|seems) (like )?you already have an account\b`,
  String.raw`\b(?<!\b(do|if|when|whether) )you already have an account with us\b(?!\s*\?)`,
  String.raw`\byou have an account (in (the|our) system|with us) already\b`,
  String.raw`\baccount (with (this|that) (e-?mail( address)?|user ?id|username) )?already exists\b`,
  String.raw`\baccount (with|for) (the given|the same|this|that|your|the) (e-?mail( address)?|user ?id|username) already exists\b`,
  String.raw`\be-?mail( address)?( you( have)? entered)? (is )?already (being )?(registered|in use|taken|used)\b`,
  String.raw`\be-?mail( address)? (?:"?[^\s"@]+@[^\s"]+?"?|"?<email>"?) (is|has) already (been )?(registered|in use|taken|used)\b`,
  String.raw`\bthat e-?mail( address)? is already in use\b`,
  String.raw`\balready (been )?registered with (another|an) account\b`,
  String.raw`\bfound an online account with this e-?mail\b`,
  String.raw`\bwe found an existing account\b`,
  String.raw`\balready associated with (another|an) (online )?account\b`,
  String.raw`\bassociated with an existing account\b`,
  String.raw`\ba user with this (\w+ )?e-?mail( address)? already exists\b`,
  String.raw`\be-?mail( address)? has already been (taken|registered|used)\b`,
  String.raw`\balready an account (associated with|registered (with|to|under)|with|for) (this|that|your|the) e-?mail\b`,
  String.raw`\ban account is already registered (with|to|under|for) (this|that|your|the) e-?mail\b`,
  String.raw`\ban account is already registered (with|to|under|for) (?:"?[^\s"@]+@[^\s"]+?"?|"?<email>"?)`,
  String.raw`\bwe already have an account (on file )?(for|with) (this|that|your|the) e-?mail\b`,
  String.raw`\b(a )?user already exists with (this|that|the|the given) (username (and|or) )?e-?mail\b`,
  String.raw`\be-?mail( address)? already exists\b`,
  String.raw`\b(customer|user|member|account) with (the same|this|that) e-?mail( address)? already exists\b`,
  String.raw`\b(customer|user|member|account) (with (the )?e-?mail( address)? )?(?:"?[^\s"@]+@[^\s"]+?"?|"?<email>"?) already exists\b`,
  String.raw`\balready associated with this (studio|location|club|gym|store)\b`,
  // Auth0's sign-up pages' ("email-in-use"; Aspenware's ski stores and every other Auth0 tenant).
  String.raw`\bthe user already exists\b`,
  // Zen Cart's.
  String.raw`\balready has a record of (that|this|your) e-?mail( address)?\b`,
  // Any other sentence that gives the address back as already registered, taken or in use: a
  // page's own copy never holds it. Not one that says what to do if it is, nor one that asks.
  String.raw`(?<!\b(if|whether|when|unless)\b[^.!?]{0,30})(<email>|[^\s"@<>]+@[^\s"<>]+)[^.!?]{0,40}\balready\b[^.!?]{0,20}\b(registered|exists|in use|taken|used|associated|on file)\b(?![^.!]*\?)`,
].join("|"), "i");

/**
 * Sign-ups only: what a site says that means the person, not the address, has an account there
 * already: Bloomingdale's "Please use a different phone number", Windstar's "claimed by a
 * different guest", the Red Cross's "matches an existing blood donor account", Enterprise's "we
 * already have a profile for you", a cinema's "Cell Phone is already associated to an account."
 */
export const PERSON_HAS_ACCOUNT = new RegExp([
  String.raw`\buse a different phone number\b`,
  String.raw`\bclaimed by a different (guest|member|customer|user)\b`,
  String.raw`\bmatches an existing [\w ]{0,30}\baccount\b`,
  String.raw`\bwe already have a profile for you\b`,
  String.raw`\bphone( number)? (is )?already (in use|registered|associated|on file|taken|linked)\b`,
  String.raw`\b(an )?account (already )?exists for this (person|phone number|member)\b`,
].join("|"), "i");

/** Whether `text` says this email already has an account on the site (EMAIL_HAS_ACCOUNT). */
export function saysAccountExists(text: string): boolean {
  return EMAIL_HAS_ACCOUNT.test(text);
}

/**
 * The site's sentence in `text` (a run's last message, with what the site said in it) that says
 * the email (`email`) or the person (`person`) already has an account there, and which; null where
 * none does. At most 200 characters, cut at a word.
 */
export function accountExistsSaid(text: string): { who: "email" | "person"; said: string } | null {
  const email = EMAIL_HAS_ACCOUNT.exec(text);
  const found = email ?? PERSON_HAS_ACCOUNT.exec(text);
  if (!found) return null;
  // The sentence around it: from the last stop, quote or bracket before it to the first stop after it.
  const before = text.slice(0, found.index);
  const start = Math.max(...[".", "!", "?", "\"", "“", "[", ":", "\n"].map((c) => before.lastIndexOf(c))) + 1;
  const tail = /[.!?\n"”\]]/.exec(text.slice(found.index + found[0].length));
  const end = tail ? found.index + found[0].length + tail.index + (/[.!?]/.test(tail[0]) ? 1 : 0) : text.length;
  // The run's own words after the site's, where its closing quote is missing.
  let said = text.slice(start, end).replace(/\s+/g, " ").replace(/\s*\b(Fix anything it highlighted|Fill it in the panel|Do that in the panel)\b.*$/, "").trim();
  if (said.length > 200) said = `${said.slice(0, 199).replace(/\s+\S*$/, "")}…`;
  return { who: email ? "email" : "person", said };
}
