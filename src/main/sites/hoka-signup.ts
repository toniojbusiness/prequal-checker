import { deckersSignup } from "./families/deckers";

/**
 * HOKA's login page is UGG's (the same sign-in, order-check and "Stay Connected" forms), with
 * its create-account tab named "Join Us". DataDome showed its slider on most loads while this
 * was mapped, so the form behind the tab is unseen here: taken to be UGG's.
 */
export default deckersSignup("hoka-signup", "HOKA", "hoka.com", "/en/us/login/");
