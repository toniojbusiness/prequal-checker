import { magentoSignup } from "./families/magento";

/** Pamono (vintage and design furniture), on Magento: its create form (first name, email, password, a required terms box, ticked, and an offers box, left unticked) reads "Sign Up"; its Cookiebot banner is answered "Use necessary cookies only". */
export default {
  ...magentoSignup("pamono-signup", "Pamono", "https://www.pamono.com/customer/account/create/", { cookies: { reject: /^use necessary cookies only$/i }, submit: /^sign up$/i }),
  category: "retail-home",
};
