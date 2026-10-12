import { aspenwareSignup } from "./families/aspenware";

/** Homewood Mountain Resort's store, on Aspenware with its own Auth0 sign-in (auth.skihomewood.com), whose create page asks a marketing Yes/No first (No). */
export default aspenwareSignup("homewood-signup", "Homewood Mountain Resort", "https://shop.skihomewood.com/login", ["skihomewood.com"]);
