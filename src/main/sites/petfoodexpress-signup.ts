import { check, choice, leave } from "../adapters/questions";
import { bigcommerceSignup } from "./families/bigcommerce";

/**
 * Pet Food Express runs a BigCommerce store (petfood.express). It adds a required "Delivery
 * Preference" (no signature, or a signature from anyone or the recipient), a harmless preference
 * answered with its first choice, "No signature required". Its box "By joining Pet Food Express
 * Rewards, you agree to our Terms & Conditions..." joins its free rewards program and agrees to its
 * terms, and its unnamed rewards disclaimer box ("Terms, conditions, and privacy agreement") agrees
 * to them too: Create Account says "Please agree to all terms and conditions before continuing"
 * without them. Its rewards card number box, for an existing card, is left empty: a number typed
 * there is turned down as "not a valid card number".
 */
export default bigcommerceSignup("petfoodexpress-signup", "Pet Food Express", "petfood.express", "https://www.petfood.express/login.php?action=create_account", [
  { id: "termsAgreement", ask: [/by joining pet food express rewards\b/, /terms, conditions, and privacy agreement/, /^i agree to the privacy policy\b/], controls: ["checkbox"], answer: () => check() },
  { id: "loyaltyCard", ask: [/\bloyaltyid\b/], controls: ["text"], answer: () => leave() },
  { id: "deliveryPreference", ask: [/delivery preference/], controls: ["radio"], answer: () => choice(/^no signature required$/i) },
]);
