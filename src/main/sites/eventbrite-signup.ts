import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { enterEmail } from "../adapters/kit/emailFirst";

/**
 * The emailed code: six capital letters and digits (or, since October 2026, digits only) on a line
 * of their own, a few lines under the line that names it a code ("Here's your one-time code", then
 * a line on using it and its expiry), which the default (digits only) never finds when it has letters.
 */
const CODE = /\b(?:[Cc]ode|[Vv]erif\w*)\b[^\n]*\n(?:[^\n]*\n){0,8}?[ \t]*([A-Z0-9]{6})[ \t\r]*(?:\n|$)/;

/**
 * Eventbrite signs in and creates accounts from one email-first page ("Welcome! What's your
 * email?"). Continue looks the email up: a known one gets "Welcome back" and its password, or
 * "Looks like you're already in our system! Check your email to create a new password." for an
 * account without one (a past ticket order), for which the site emails a set-password link, or a
 * social sign-in it is connected to; a new one gets "Create an account", the create form: the
 * email (shown, with "Edit Email"), "Confirm email" (which refuses pasted text), first and last
 * name (seen live in October 2026 as a step of its own: first name, an optional last name and
 * Continue), a password of at least 8 characters with an uppercase and a lowercase letter, a number
 * and a special character, and, where the site shows it, a box accepting the Terms of Service,
 * ticked; ending in "Create account". The page's "Continue" also agrees to the Terms of Service.
 * The site can ask for a CAPTCHA when the form is sent, which goes to the user, and emails a code
 * of capital letters and digits to verify the address, which Gmail types (see CODE). The create form was read from the
 * site's script, as the email step can't be passed without typing.
 *
 * Since October 2026 a new email instead goes to Eventbrite's sign-in service
 * (id.auth.eventbrite.com): "Check your email for a code", whose box takes the emailed code and
 * whose "Submit" sends it, then "Let's set up your account": first and last name and "Continue",
 * which agrees to the Terms of Service and makes the account, and opens Eventbrite's own pages,
 * signed in.
 */
export default {
  kind: "signup",
  id: "eventbrite-signup",
  name: "Eventbrite",
  startUrl: "https://www.eventbrite.com/signin/signup/",
  // Its pages' scripts come from its own CDN, evbstatic.com: without it the page stays blank.
  allowedDomains: ["eventbrite.com", "evbstatic.com"],
  // The code it emails once the form is sent ("Resend code"), from its own domain
  // (login.eventbrite.com).
  emailed: { from: ["eventbrite.com"], code: CODE, confirm: /^submit$/i },
  async fill(ctx) {
    const email = await enterEmail(ctx, {
      email: 'input#email[name="email"]',
      button: /^continue$/i,
      // Its create form now opens on the names ("First name", "Last name (optional)", Continue).
      newEmail: /\bconfirm email\b|\bfirst name\b|\blet['’]s set up your account\b/i,
      knownEmail: /\bwelcome back\b|\benter your password to log in\b|\balready in our system\b|\bhas been used in eventbrite before\b|\byour account is connected to (apple|facebook|google)\b|\bsocial account associated\b/i,
    });
    if (email === "existing-account") {
      ctx.log("Eventbrite already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    // The names' Continue leads on to the rest of the form, ending in "Create account".
    return fillSteps(ctx, { next: /^continue$/i, submit: /^create account$/i, signUp: true, maxSteps: 4, signedInAt: /^https:\/\/www\.eventbrite\.com\/(?!signin)/ });
  },
} satisfies SignupAdapter;
