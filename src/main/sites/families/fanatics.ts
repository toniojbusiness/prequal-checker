import type { Cdp } from "../../cdp";
import { clickIfShown } from "../../adapters/kit/popups";

/**
 * Fanatics' storefront platform (Fanatics, the league shops, Lids) opens a "SIGN UP & SAVE"
 * offer over the page a few seconds after it loads ("Get 10% off when you sign up for email and
 * texts"): an email box whose "Continue" signs the email up for marketing emails. Its close
 * button is the platform's modal close button, which the "Sign in or join us" dialog shares, so
 * only the offer's own dialog is closed.
 */
const SIGN_UP_AND_SAVE_CLOSE = 'section[role="dialog"]:has([data-trk-id="sms-opt-in-continue"]) [data-trk-id="modal-close-button"]';

/** Closes the platform's email-offer pop-up if it shows within `timeoutMs`. Returns whether it did. */
export function closeSignUpAndSave(cdp: Cdp, timeoutMs = 1000): Promise<boolean> {
  return clickIfShown(cdp, SIGN_UP_AND_SAVE_CLOSE, timeoutMs);
}
