import { bigcommerceSignup } from "./families/bigcommerce";

/** Koa Coffee (Kona coffee roaster), on BigCommerce. */
export default { ...bigcommerceSignup("koacoffee-signup", "Koa Coffee", "koacoffee.com", "https://koacoffee.com/login.php?action=create_account"), category: "retail-food" };
