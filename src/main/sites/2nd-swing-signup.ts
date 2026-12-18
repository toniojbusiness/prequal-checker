import { withPasswordRule } from "../adapters/kit/password";
import type { SignupAdapter } from "../adapters/types";
import { magentoSignup } from "./families/magento";

const store = magentoSignup("2nd-swing-signup", "2nd Swing Golf", "https://www.2ndswing.com/customer/account/create/");

/**
 * The password box's own rule, as Magento states it on the box (data-password-min-length="8",
 * data-password-min-character-sets="3"): 8 or more characters of at least 3 of its 4 kinds
 * (lowercase, uppercase, digits, special characters).
 */
const PASSWORD_RULE = (password: string) => password.length >= 8 && [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((kind) => kind.test(password)).length >= 3;

/**
 * 2nd Swing Golf, on Magento: its form adds a privacy box, which is ticked. Magento turns a
 * password of fewer kinds down in words the filler can't read a rule from ("Minimum of different
 * classes of characters in password is 3"), so the rule is declared: the first saved password
 * that fits is typed, where the run used to stop on the refusal.
 */
export default {
  ...store,
  fill: (ctx) => store.fill(withPasswordRule(ctx, PASSWORD_RULE, "2nd Swing Golf takes only passwords of 8 or more characters of at least 3 kinds (lowercase, uppercase, digits, special characters)")),
} satisfies SignupAdapter;
