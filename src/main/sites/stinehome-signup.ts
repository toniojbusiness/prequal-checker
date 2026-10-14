import { withPasswordRule } from "../adapters/kit/password";
import type { SignupAdapter } from "../adapters/types";
import { sfccSignup } from "./families/sfcc";

/** Its rule, shown under the box: 8 or more characters with a capital letter, a digit and a symbol. */
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

/**
 * Stine Home + Yard (home, lumber and yard stores in Louisiana and Texas), on Salesforce Commerce
 * Cloud: /login?action=register's create form asks first and last name, a phone (no code is
 * texted), the email twice and the password twice; "Create Account" creates the account. Its
 * privacy banner is answered "Do Not Sell My Personal Information".
 */
const store = sfccSignup("stinehome-signup", "Stine Home + Yard", "https://www.stinehome.com/login?action=register", { cookies: { reject: /^do not sell my personal information$/i } });

export default {
  ...store,
  category: "retail-home",
  fill: (ctx) => store.fill(withPasswordRule(ctx, PASSWORD_RULE, "Stine Home + Yard takes only passwords of 8 or more characters with a capital letter, a digit and a symbol")),
} satisfies SignupAdapter;
