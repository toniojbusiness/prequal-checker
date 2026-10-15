import { withPasswordRule } from "../adapters/kit/password";
import { audienceviewSignup } from "./families/audienceview";

/** Its rule as its form gives it: at least one upper case letter, one lower case letter, one digit and one symbol, and 9 or more characters. */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{9,}$/;

const STORE = audienceviewSignup("berkeleyplayhouse-signup", "Berkeley Playhouse", "tickets.berkeleyplayhouse.org", "berkeleyplayhouse.org");

/** Berkeley Playhouse (musical theatre, Berkeley, California): its box-office account, on AudienceView Unlimited (families/audienceview.ts). */
export default {
  ...STORE,
  fill: (ctx) => STORE.fill(withPasswordRule(ctx, PASSWORD_RULE, "Berkeley Playhouse takes only passwords of 9 or more characters with an upper and a lower case letter, a digit and a symbol")),
} satisfies typeof STORE;
