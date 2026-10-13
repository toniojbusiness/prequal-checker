import { bigcommerceSignup } from "./families/bigcommerce";

/** Autogeek (car care products), on BigCommerce: its form also requires a phone. */
export default { ...bigcommerceSignup("autogeek-signup", "Autogeek", "autogeek.net"), category: "retail-tools" };
