import { t, formatList, mark } from "./i18n";

/**
 * The OneProfile account's password policy, as the user pool enforces it (infra/lib/auth.ts): shown
 * on the sign-up and new-password forms, and checked before a password is sent, so the user hears
 * at once what Cognito would say.
 */
export const PASSWORD_POLICY = mark("At least 12 characters, with upper and lower case letters, a number and a symbol.");

/** The characters Cognito counts as symbols. */
const SYMBOLS = "^$*.[]{}()?-\"!@#%&/\\,><':;|_~`+= ";

/** What `password` lacks for the policy, in words, or null when it meets it. */
export function passwordProblem(password: string): string | null {
  if (!password) return t("Enter a password.");
  if (password !== password.trim()) return t("A password can't start or end with a space.");
  const short = password.length < 12;
  const missing = [
    /[A-Z]/.test(password) ? "" : t("an upper case letter"),
    /[a-z]/.test(password) ? "" : t("a lower case letter"),
    /[0-9]/.test(password) ? "" : t("a number"),
    [...password].some((c) => SYMBOLS.includes(c)) ? "" : t("a symbol"),
  ].filter(Boolean);
  if (!short && !missing.length) return null;
  // "At least" goes with the 12 characters, the first of the list.
  if (short) return t("The password needs at least {missing}.", { missing: formatList([t("12 characters"), ...missing]) });
  return t("The password needs {missing}.", { missing: formatList(missing) });
}
