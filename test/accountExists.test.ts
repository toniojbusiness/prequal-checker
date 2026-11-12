// What sites say when the email or the person already has an account there (src/main/adapters/
// accountExists.ts): read by the step filler and the site families, and from a run's last words,
// so the site ends as "Account already exists" rather than under Needs you or failed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { accountExistsSaid, EMAIL_HAS_ACCOUNT, PERSON_HAS_ACCOUNT, saysAccountExists } from "../src/main/adapters/accountExists";

/** The sites' own words, as real runs met them (the address in them changed), and the platforms'. */
const EMAIL_SAYS = [
  // Under Needs you in the main and Jr profiles' runs, before this read them.
  "User with email sam.sample@example.com already exists",
  'User "sam.sample@example.com" already exists in the system.',
  "ERROR MESSAGE THE USERNAME SAMSAMPLE IS ALREADY TAKEN. PLEASE CHOOSE A DIFFERENT USERNAME. THE EMAIL ADDRESS SAM.SAMPLE@EXAMPLE.COM IS ALREADY TAKEN.",
  "Oops! Something went wrong. Please enter a valid value in all the required fields before proceeding. We already have an account on file for that email address",
  "Sorry buddy, you cannot create this account. Looks like you have an account in the system already :(",
  // As the redacted reason has them.
  "User with email <email> already exists",
  'User "<email>" already exists in the system.',
  "THE EMAIL ADDRESS <email> IS ALREADY TAKEN.",
  // Those the step filler read before.
  "Looks like you already have an account!",
  "It looks like you already have an account with us!",
  "An account already exists with this email address.",
  "This email address appears to be associated with an existing account.",
  "An account with that user id already exists",
  "The email address you have entered is already registered with Dell.",
  "The email has already been taken.",
  "There's already an account associated with this email address or phone number.",
  "A user already exists with the given Username and Email.",
  "Email address already exists.",
  "A customer with the same email address already exists",
  "Email is already associated with this studio",
  // The platforms'.
  "There is already an account with this email address. If you are sure that it is your email address, click here to get your password.",
  "An account is already registered with your email address. Please log in.",
  // WooCommerce's now, the address in it: 129 WooCommerce sign-ups under Needs you in the 2026-11-12 run.
  "An account is already registered with sam.sample@example.com. Please log in or use a different email address.",
  "Error: An account is already registered with <email>. Please log in or use a different email address.",
  "An account with the given email already exists.",
  "Sorry, that email address is already used!",
  "The email address is already in use by another account.",
  "This email address is already being used.",
  "Email has already been taken",
  "You already have an account with us. Sign in to continue.",
  "It seems you already have an account",
  "We found an existing account",
  // Auth0's (every Aspenware ski store under Needs you in the 2026-11-12 run, each made on 2026-11-10).
  "The user already exists.",
  // Zen Cart's.
  "Our system already has a record of that email address - please try logging in with that email address.",
  // Other sentences that give the address back as taken.
  "Email <email> is already in use, please sign in.",
  "sam.sample@example.com is already on file. Sign in or reset your password.",
  "<email> already exists in our records",
];

/** Words on sign-up forms that don't say so: the sign-in links, and a username someone else has. */
const NOT_SAID = [
  "Already have an account? Sign in",
  "Do you already have an account with us? Log in",
  "If you already have an account with us, sign in here.",
  "If you already have an account, please sign in.",
  "Already registered? Log in here",
  "Already a member? Sign in",
  "The username samsample is already taken. Please choose a different username.",
  "The selected username is already taken.",
  "This username already exists",
  "An account is already registered with that username. Please choose another.",
  "The username provided is in use already.",
  "Please enter a valid email address.",
  "Create an account with your email address",
  "Sign-up sent.",
  "If <email> is already on file with us, sign in instead.",
  "Is <email> already on file? Sign in",
  "When your email is already on file, we send you a link.",
  "Members whose email is already on file can sign in below.",
];

test("the sites' words that the email has an account already are read so, and a create form's links aren't", () => {
  for (const said of EMAIL_SAYS) assert.ok(saysAccountExists(said), said);
  for (const said of NOT_SAID) assert.ok(!saysAccountExists(said), said);
  for (const said of NOT_SAID) assert.ok(!PERSON_HAS_ACCOUNT.test(said), `person: ${said}`);
});

test("the sites' words that the person has an account already are the person's, not the email's", () => {
  for (const said of [
    "Cell Phone is already associated to an account.",
    "Please use a different phone number.",
    "This email or phone has been claimed by a different guest.",
    "The information entered matches an existing blood donor account.",
    "It looks like we already have a profile for you.",
    "This phone number is already registered.",
  ]) {
    assert.ok(PERSON_HAS_ACCOUNT.test(said), said);
    assert.equal(accountExistsSaid(said)?.who, "person", said);
  }
  assert.ok(!EMAIL_HAS_ACCOUNT.test("Cell Phone is already associated to an account."));
});

test("a run's last words give the site's sentence that says so, for the summary", () => {
  assert.deepEqual(
    accountExistsSaid('The site hasn\'t created the account yet. It says: "User with email <email> already exists" Fix anything it highlighted and click "Sign up" in the panel yourself, then click Continue in the sidebar.'),
    { who: "email", said: "User with email <email> already exists" },
  );
  // Without the site's closing quote, the run's own words after it are left out.
  assert.equal(accountExistsSaid("The site hasn't created the account yet. It answered: \"An account with the given email already exists Fix anything it highlighted, then click Continue in the sidebar.")?.said, "An account with the given email already exists");
  assert.deepEqual(
    accountExistsSaid('The site hasn\'t created the account yet. It says: "Oops! Something went wrong. Please enter a valid value in all the required fields before proceeding. We already have an account on file for that email address Once you have corrected the issues, click on the \'Create My Account\' button below." Fix anything it highlighted and create the account in the panel yourself.'),
    { who: "email", said: "We already have an account on file for that email address Once you have corrected the issues, click on the 'Create My Account' button below." },
  );
  assert.deepEqual(accountExistsSaid("The site hasn't created the account yet. It says: \"Cell Phone is already associated to an account.\" Fix anything it highlighted."), { who: "person", said: "Cell Phone is already associated to an account." });
  assert.equal(accountExistsSaid("The site hasn't created the account yet. It says: \"The selected username is already taken.\""), null);
  // Long words are cut at a word, so the summary's line stays short.
  const said = accountExistsSaid(`An account with this email already exists ${"and more words ".repeat(30)}`)!.said;
  assert.ok(said.length <= 200 && said.endsWith("…"), said);
});
