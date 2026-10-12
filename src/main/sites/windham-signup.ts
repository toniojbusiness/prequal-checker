import { aspenwareSignup } from "./families/aspenware";

/** Windham Mountain Club's store, on Aspenware with its own Auth0 sign-in (auth.windhammountain.com). */
export default aspenwareSignup("windham-signup", "Windham Mountain Club", "https://shop.windhammountain.com/login", ["windhammountain.com"]);
