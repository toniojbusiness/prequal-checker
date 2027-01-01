import { mark } from "./i18n";

/**
 * The Privacy Policy's key points, its "In short" (legal/privacy-policy.md), for the sign-in screen
 * in a language but English, translated beside the note that the English text is the one that
 * applies. A test keeps each one the policy's own words, so a change to the policy changes them.
 */
export const PRIVACY_IN_SHORT = [
  mark("Your profile never reaches us in a form we can read. Your name, date of birth, Social Security number, address, income, driver's license, the passwords saved for sites, your Gmail connection and your results stay on your computer, encrypted. Our servers never receive them, unless you turn on backup: then your profiles are encrypted on your computer with a passphrase only you know before they are sent, so we can't read them. A phone you pair is shown your runs and how they went, encrypted end to end, and never your profiles' details."),
  mark("How sites go, without your details. Once you accept this version, the app tells us how each site's run ended: which site, whether an account was made, and for one that wasn't, why, in a line with your details taken out. It never says who you are, which profile ran, or what you typed, and we keep it only as each site's daily totals, for about 30 days, to find and fix sites that stop working. You can turn it off: Help improve sites, on the Account card (section 4, \"Site outcomes\")."),
  mark("Our servers hold your account, not your identity: your email address, your plan and trial, your computers, and records that keep plans to their limits, charge OneProfile Run's runs, and keep accounts secure."),
  mark("Gmail is read on your computer only, with read-only access, to finish your sign-ups and, if you turn them on, to unsubscribe you from those sites' marketing email (Inbox cleanup) and to list the discounts those stores emailed you (Welcome offers). Nothing from your email reaches us in a form we can read."),
  mark("Stripe handles payments. We never see your card number."),
  mark("No ads, no trackers, no selling. We don't sell or share your information for advertising, and the app and these pages contain no analytics or tracking of you: site outcomes say how sites go, not what you do."),
] as const;
