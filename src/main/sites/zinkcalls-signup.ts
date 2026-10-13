import { bigcommerceSignup } from "./families/bigcommerce";

/** Zink Calls (duck, goose and turkey calls), on BigCommerce: its form also requires a phone. */
export default { ...bigcommerceSignup("zinkcalls-signup", "Zink Calls", "zinkcalls.com"), category: "retail-sports" };
