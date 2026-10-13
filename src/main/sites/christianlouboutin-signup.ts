import { withPasswordRule } from "../adapters/kit/password";
import { magentoSignup } from "./families/magento";

/**
 * Its rule as its form gives it: "at least 8 characters, an uppercase character, a digit, no
 * special characters like ^, ', #, %, &, *".
 */
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*\d)[^\^'#%&*]{8,}$/;

const STORE = magentoSignup("christianlouboutin-signup", "Christian Louboutin US", "https://us.christianlouboutin.com/customer/account/create/");

/** Christian Louboutin (luxury shoes and bags), on Magento (US store): its create form asks a name prefix, with an optional phone and birth date left empty, a communications box left unticked and a required terms box ticked. */
export default {
  ...STORE,
  category: "retail-apparel",
  fill: (ctx) => STORE.fill(withPasswordRule(ctx, PASSWORD_RULE, "Christian Louboutin takes only passwords of 8 or more characters with an upper case letter and a digit, and none of ^ ' # % & *")),
} satisfies typeof STORE;
