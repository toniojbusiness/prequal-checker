import { mark } from "./i18n";

/**
 * The Privacy Policy's key points, its "In short" (legal/privacy-policy.md), for the sign-in screen
 * in a language but English, translated beside the note that the English text is the one that
 * applies. A test keeps each one the policy's own words, so a change to the policy changes them.
 */
export const PRIVACY_IN_SHORT = [
  mark("Your profile never reaches us in a form we can read. Your name, date of birth, Social Security number, address, income, driver's license, the passwords saved for sites, your Gmail connection and your results stay on your computer, encrypted. Our servers never receive them, unless you turn on backup: then your profiles are encrypted on your computer with a passphrase only you know before they are sent, so we can't read them. A phone you pair is shown your runs and how they went, encrypted end to end, and never your profiles' details."),
  mark("Our servers hold your account, not your identity: your email address, your plan and trial, your computers, and records that keep plans to their limits, charge OneProfile Run's runs, and keep accounts secure."),
  mark("Gmail is read on your computer only, with read-only access, to finish your sign-ups and, if you turn on Inbox cleanup, to unsubscribe you from those sites' marketing email. Nothing from your email reaches us."),
  mark("Stripe handles payments. We never see your card number."),
  mark("No ads, no trackers, no selling. We don't sell or share your information for advertising, and the app and these pages contain no analytics or tracking."),
] as const;
