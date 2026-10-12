import { aspenwareSignup } from "./families/aspenware";

/** Grand Targhee Resort's store, on Aspenware with its own Auth0 sign-in (auth.grandtarghee.com); its cookie dialog's "Reject All". */
export default aspenwareSignup("grandtarghee-signup", "Grand Targhee Resort", "https://shop.grandtarghee.com/login", ["grandtarghee.com"], { cookies: { reject: /^reject all$/i } });
