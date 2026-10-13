// Picking a saved account password for a site's rule, the retry after a site turns one down, and
// the alternate passwords' checks. Run with node --test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withPasswordRule } from "../src/main/adapters/kit/password";
import { nextPassword, passwordsOf, ruleFromMessage, withSitePassword, type SavedPassword } from "../src/main/adapters/passwords";
import { redactor } from "../src/main/adapters/stepFiller";
import type { AdapterContext } from "../src/main/adapters/types";
import { toView, validateProfile } from "../src/main/profile";
import type { PasswordVariant, Profile } from "../src/shared/types";
import { testProfile } from "./profile";

// Made-up values: a main password with a space and a symbol, one of letters and digits, a long one.
const MAIN = "correct horse battery?";
const NO_SPECIAL = "CorrectHorse42";
const LONG = "correcthorsebatterystaple";
// The main one with a "!" added, as the user saves it for sites that need 15+ and a symbol.
const LONG_SPECIAL = "Correct horse battery1!";
const withPasswords: Profile = { ...testProfile, accountPassword: MAIN, accountPasswordNoSpecial: NO_SPECIAL, accountPasswordLong: LONG, accountPasswordLongSpecial: LONG_SPECIAL };
const SAVED = [MAIN, NO_SPECIAL, LONG, LONG_SPECIAL];

function contextFor(profile: Profile): { ctx: AdapterContext; logs: string[] } {
  const logs: string[] = [];
  const ctx = { profile, log: (line: string) => void logs.push(line), handOff: async () => {} } as unknown as AdapterContext;
  return { ctx, logs };
}

const BUCKLE = /^[A-Za-z0-9!@#$%^&*]{8,32}$/;

test("the saved passwords go in the order main, without special characters, long, leaving out empty ones", () => {
  assert.deepEqual(passwordsOf(withPasswords).map((p) => p.variant), ["main", "no-special", "long", "long-special"]);
  assert.deepEqual(passwordsOf({ ...withPasswords, accountPasswordNoSpecial: "" }).map((p) => p.variant), ["main", "long", "long-special"]);
  assert.deepEqual(passwordsOf(testProfile), []);
});

test("a declared rule takes the first saved password that fits it", () => {
  const cases: Array<[string, RegExp | ((p: string) => boolean), PasswordVariant | null, string]> = [
    ["fits the main one", /^.{8,}$/, "main", MAIN],
    ["only letters, digits and some symbols (Buckle)", BUCKLE, "no-special", NO_SPECIAL],
    ["16 or more characters with no spaces", /^\S{16,}$/, "long", LONG],
    ["15 or more with a digit, both cases and a symbol (Cornerstone)", /^(?=.*\d)(?=.*[A-Z])(?=.*[a-z])(?=.*[^A-Za-z0-9]).{15,}$/, "long-special", LONG_SPECIAL],
    ["none fits", /^\d+$/, null, ""],
  ];
  for (const [name, rule, variant, password] of cases) {
    const { ctx, logs } = contextFor(withPasswords);
    const run = withPasswordRule(ctx, rule, "Example takes only some passwords");
    assert.equal(run.passwordVariant, variant ?? undefined, name);
    assert.equal(run.profile.accountPassword, password, name);
    assert.equal(run.passwordRule, "Example takes only some passwords", name);
    // The other passwords stay for the profile, and the log never holds a value.
    assert.equal(run.profile.accountPasswordNoSpecial, NO_SPECIAL, name);
    assert.ok(logs.every((line) => SAVED.every((value) => !line.includes(value))), name);
    if (variant === "no-special") assert.deepEqual(logs, ["Example takes only some passwords, and your main password isn't one, so it uses your password without special characters"]);
    if (variant === "long-special") assert.deepEqual(logs, ["Example takes only some passwords, and your main password isn't one, so it uses your long password with a special character"]);
    if (variant === null) assert.deepEqual(logs, ["Example takes only some passwords, and none of your saved passwords is one, so choose one for this site"]);
  }
});

test("a declared rule with only the main password saved works as before", () => {
  const { ctx, logs } = contextFor({ ...testProfile, accountPassword: MAIN });
  const run = withPasswordRule(ctx, BUCKLE, "Buckle takes only passwords of 8 to 32 letters, digits and !@#$%^&*");
  assert.equal(run.profile.accountPassword, "");
  assert.deepEqual(logs, ["Buckle takes only passwords of 8 to 32 letters, digits and !@#$%^&*, and your main password isn't one, so choose one for this site"]);
  const { ctx: fits } = contextFor({ ...testProfile, accountPassword: NO_SPECIAL });
  assert.equal(withPasswordRule(fits, BUCKLE, "Buckle").profile.accountPassword, NO_SPECIAL);
  // A function rule is given the profile (PVH's: not the email itself).
  const { ctx: noneSaved } = contextFor(testProfile);
  assert.equal(withPasswordRule(noneSaved, () => true, "Any").profile.accountPassword, "");
});

test("a site's refusal is read as a rule only when it is about characters, symbols or length", () => {
  const buckle = ruleFromMessage("Password must be 8 to 32 characters with numbers, letters, or !@#$%^&*")!;
  assert.ok(buckle);
  assert.equal(buckle(MAIN), false);
  assert.equal(buckle(NO_SPECIAL), true);
  assert.equal(buckle("Abc!@#12"), true);
  assert.equal(buckle("short1"), false);
  assert.equal(buckle("a".repeat(33)), false);

  const noSymbols = ruleFromMessage("Your password can't contain special characters.")!;
  assert.equal(noSymbols(MAIN), false);
  assert.equal(noSymbols(NO_SPECIAL), true);
  assert.equal(ruleFromMessage("Use letters and numbers only")!(NO_SPECIAL), true);
  assert.equal(ruleFromMessage("Password contains invalid characters")!(MAIN), false);

  const long = ruleFromMessage("Password must be at least 16 characters long")!;
  assert.equal(long(NO_SPECIAL), false);
  assert.equal(long(LONG), true);
  assert.equal(ruleFromMessage("Must be between 12 and 20 characters")!(LONG), false);
  assert.equal(ruleFromMessage("Use 15 or more characters")!(LONG), true);

  // A symbol the site asks for is a requirement, not all it allows.
  const needsSymbol = ruleFromMessage("Password must contain at least one special character (!@#$%)")!;
  assert.equal(needsSymbol(NO_SPECIAL), false);
  assert.equal(needsSymbol(MAIN), true);
  const kinds = ruleFromMessage("Must include at least 8 characters, a number and an uppercase letter")!;
  assert.equal(kinds("lowercase1"), false);
  assert.equal(kinds(NO_SPECIAL), true);

  // Nothing about a password's rule.
  assert.equal(ruleFromMessage("This field is required"), null);
  assert.equal(ruleFromMessage("Passwords don't match"), null);
  assert.equal(ruleFromMessage("Username is taken."), null);
  assert.equal(ruleFromMessage("Your password has too many characters"), null);
  // Another box's rule said beside the password box (edX's username), unless it names the password too.
  assert.equal(ruleFromMessage("Username must be between 2 and 30 characters."), null);
  assert.equal(ruleFromMessage("Email must be at least 6 characters"), null);
  assert.ok(ruleFromMessage("Your password must not contain your username and must be at least 16 characters"));
});

test("after a refusal the next untried saved password that fits what the site says is tried", () => {
  const saved = passwordsOf(withPasswords);
  const variant = (p: SavedPassword | null) => p?.variant ?? null;
  const main = new Set<PasswordVariant>(["main"]);
  assert.equal(variant(nextPassword(saved, main, "Password must be 8 to 32 characters with numbers, letters, or !@#$%^&*")), "no-special");
  assert.equal(variant(nextPassword(saved, main, "Password must be at least 16 characters")), "long");
  // The first that fits, in order: both do here.
  assert.equal(variant(nextPassword(saved, main, "Special characters are not allowed")), "no-special");
  assert.equal(variant(nextPassword(saved, new Set<PasswordVariant>(["main", "no-special"]), "Special characters are not allowed")), "long");
  // None fits, or nothing the site said is a rule: the box goes to the user.
  // Length and a symbol: only the last one has both.
  assert.equal(variant(nextPassword(saved, main, "Password must be at least 15 characters and contain at least one special character")), "long-special");
  assert.equal(variant(nextPassword(saved, new Set<PasswordVariant>(["main", "no-special", "long"]), "Use 15 or more characters")), "long-special");
  assert.equal(nextPassword(saved, new Set<PasswordVariant>(["main", "long-special"]), "Password must be at least 15 characters and contain at least one special character"), null);
  assert.equal(nextPassword(saved, main, "Password must be 8 to 12 characters"), null);
  assert.equal(nextPassword(saved, main, "Something went wrong"), null);
  assert.equal(nextPassword(passwordsOf({ ...testProfile, accountPassword: MAIN }), main, "Special characters are not allowed"), null);
});

test("the alternate passwords are checked, kept as typed, and never shown or recorded", () => {
  const ok = validateProfile(withPasswords);
  assert.equal(ok.accountPasswordNoSpecial, NO_SPECIAL);
  assert.equal(ok.accountPasswordLong, LONG);
  // Spaces can be part of a long password.
  assert.equal(validateProfile({ ...withPasswords, accountPasswordLong: " sixteen chars ok " }).accountPasswordLong, " sixteen chars ok ");
  assert.throws(() => validateProfile({ ...withPasswords, accountPasswordNoSpecial: "Correct-Horse42" }), /password without special characters must be at least 8 letters and digits/);
  assert.throws(() => validateProfile({ ...withPasswords, accountPasswordNoSpecial: "Correct Horse42" }), /password without special characters/);
  assert.throws(() => validateProfile({ ...withPasswords, accountPasswordNoSpecial: "Abc1234" }), /password without special characters/);
  assert.throws(() => validateProfile({ ...withPasswords, accountPasswordLong: "fifteen chars!!" }), /long password must be at least 16 characters/);
  assert.equal(validateProfile({ ...withPasswords, accountPasswordLong: "sixteen chars!!!" }).accountPasswordLong, "sixteen chars!!!");

  assert.equal(ok.accountPasswordLongSpecial, LONG_SPECIAL);
  assert.equal(validateProfile({ ...withPasswords, accountPasswordLongSpecial: "fifteen chars!!" }).accountPasswordLongSpecial, "fifteen chars!!");
  assert.throws(() => validateProfile({ ...withPasswords, accountPasswordLongSpecial: "fourteen char!" }), /long password with a special character must be at least 15 characters/);
  assert.throws(() => validateProfile({ ...withPasswords, accountPasswordLongSpecial: "fifteen characters" }), /long password with a special character/);
  // Only the symbols the field names count.
  assert.throws(() => validateProfile({ ...withPasswords, accountPasswordLongSpecial: "fifteen chars??" }), /long password with a special character/);

  // A profile saved before these were added loads with none.
  const { accountPasswordNoSpecial: _, accountPasswordLong: __, accountPasswordLongSpecial: ___, ...older } = withPasswords;
  const loaded = validateProfile(older);
  assert.equal(loaded.accountPasswordNoSpecial, "");
  assert.equal(loaded.accountPasswordLong, "");
  assert.equal(loaded.accountPasswordLongSpecial, "");
  assert.equal(loaded.accountPassword, MAIN);

  const view = toView(ok);
  assert.equal(view.hasAccountPasswordNoSpecial, true);
  assert.equal(view.hasAccountPasswordLong, true);
  assert.equal(view.hasAccountPasswordLongSpecial, true);
  assert.equal(toView(loaded).hasAccountPasswordLong, false);
  assert.equal(toView(loaded).hasAccountPasswordLongSpecial, false);
  // The sidebar gets the profile as it was stored, before it is checked: an older one, too.
  assert.equal(toView(older as Profile).hasAccountPasswordNoSpecial, false);
  assert.equal(toView(older as Profile).hasAccountPasswordLong, false);
  assert.equal(toView(older as Profile).hasAccountPasswordLongSpecial, false);
  const shown = JSON.stringify(view);
  for (const value of SAVED) assert.ok(!shown.includes(value));

  const redact = redactor(ok);
  assert.equal(redact(`typed ${NO_SPECIAL} then ${LONG} then ${LONG_SPECIAL}`), "typed <accountPasswordNoSpecial> then <accountPasswordLong> then <accountPasswordLongSpecial>");
});

// Made up: a password saved for one site only, which fits Hard Rock's rule as none of the four does.
const SITE_ONLY = "HorseBattery7%x";
const HARD_ROCK = /^(?=.*[!@#$%*])(?=.*\d)(?=.*[a-z])(?=.*[A-Z])[A-Za-z0-9!@#$%*]{8,}$/;

test("a password saved for one site goes first there, and nowhere else", () => {
  const profile: Profile = { ...withPasswords, sitePasswords: { "hard-rock-signup": SITE_ONLY } };
  assert.deepEqual(passwordsOf(profile, "hard-rock-signup").map((p) => p.variant), ["site", "main", "no-special", "long", "long-special"]);
  assert.deepEqual(passwordsOf(profile, "other-signup").map((p) => p.variant), ["main", "no-special", "long", "long-special"]);
  assert.deepEqual(passwordsOf(profile).map((p) => p.variant), ["main", "no-special", "long", "long-special"]);
  // A profile saved before there were any has none.
  const { sitePasswords: _, ...older } = profile;
  assert.deepEqual(passwordsOf(older as Profile, "hard-rock-signup").map((p) => p.variant), ["main", "no-special", "long", "long-special"]);

  // The run's context types it there, and says which one by name only.
  const { ctx, logs } = contextFor(profile);
  const run = withSitePassword(ctx, "hard-rock-signup");
  assert.equal(run.profile.accountPassword, SITE_ONLY);
  assert.equal(run.passwordVariant, "site");
  assert.deepEqual(logs, ["Using the password saved for this site"]);
  assert.equal(withSitePassword(ctx, "other-signup"), ctx);

  // A site rule picks it where it fits, and else one of the four.
  const ruled = withPasswordRule(run, HARD_ROCK, "Hard Rock takes only ...");
  assert.equal(ruled.profile.accountPassword, SITE_ONLY);
  assert.equal(ruled.passwordVariant, "site");
  const longOnly = withPasswordRule(run, /^[a-z]{20,}$/, "Long ones of small letters only");
  assert.equal(longOnly.passwordVariant, "long");
  assert.equal(longOnly.profile.accountPassword, LONG);
});

test("site passwords are kept as typed, only with a site, never shown, and taken out of anything logged", () => {
  const ok = validateProfile({ ...withPasswords, sitePasswords: { "hard-rock-signup": ` ${SITE_ONLY}`, "": "x", "empty-signup": "", "odd-signup": 5 as unknown as string } });
  assert.deepEqual(ok.sitePasswords, { "hard-rock-signup": ` ${SITE_ONLY}` });
  assert.deepEqual(validateProfile(withPasswords).sitePasswords, {});
  const view = toView(ok);
  assert.equal("sitePasswords" in view, false);
  assert.ok(!JSON.stringify(view).includes(SITE_ONLY));
  assert.equal(redactor(validateProfile({ ...withPasswords, sitePasswords: { "hard-rock-signup": SITE_ONLY } }))(`typed ${SITE_ONLY}`), "typed <accountPassword>");
});
