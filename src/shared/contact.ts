import contact from "../../config/contact.json";

/**
 * Where customers reach the developer, from config/contact.json, the one place it is written: the
 * app's support line (src/shared/plan.ts), the site's contact page (scripts/site.mjs) and the
 * contact the terms of service and privacy policy give.
 */

/** The Telegram handle, as it is shown. */
export const TELEGRAM_HANDLE = `@${contact.telegram}`;

/** The handle's link, opened in the browser. */
export const TELEGRAM_URL = `https://t.me/${contact.telegram}`;

/** The owner's notice that says so (docs/deployment.md, "The notice"), which `npm run notice` publishes. */
export const TELEGRAM_NOTICE = { text: `Questions or problems? Message me on Telegram: ${TELEGRAM_HANDLE}`, url: TELEGRAM_URL };
