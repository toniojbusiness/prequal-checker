/**
 * The Gmail setup guide's links and the check of a pasted OAuth client, shared by the sidebar
 * (which explains a mistake as it is typed) and the main process (which never saves one).
 */

import { t } from "./i18n";
import type { GmailStatus } from "./types";

/** A profile with no OAuth client saved and no Gmail connected, alone on its account: where the sidebar's Gmail card starts. */
export const NO_GMAIL: GmailStatus = { clientId: "", connected: false, account: null, connecting: false, ended: false, address: "", mismatch: false, profiles: [] };

/**
 * The Google pages the setup guide opens in the system browser, by name. The sidebar asks for a
 * name, never a URL, so it can open nothing else. Each acts on the project chosen in the
 * console's project picker.
 */
export const GMAIL_GUIDE_LINKS = {
  newProject: "https://console.cloud.google.com/projectcreate",
  gmailApi: "https://console.cloud.google.com/apis/library/gmail.googleapis.com",
  consentScreen: "https://console.cloud.google.com/auth/overview",
  testUsers: "https://console.cloud.google.com/auth/audience",
  scopes: "https://console.cloud.google.com/auth/scopes",
  newClient: "https://console.cloud.google.com/auth/clients/create",
  clients: "https://console.cloud.google.com/auth/clients",
  connections: "https://myaccount.google.com/connections",
} as const;

export type GmailGuideLink = keyof typeof GMAIL_GUIDE_LINKS;

/** The URL of guide link `name`, or null for any other name. */
export function gmailGuideUrl(name: unknown): string | null {
  return typeof name === "string" && Object.hasOwn(GMAIL_GUIDE_LINKS, name) ? GMAIL_GUIDE_LINKS[name as GmailGuideLink] : null;
}

/** What a pasted client ID or secret is, once spaces and quotes copied around it are dropped. */
export function cleanPasted(value: string): string {
  return value.trim().replace(/^["'`]+|["'`]+$/g, "").trim();
}

const CLIENT_ID = /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/;
const SECRET_PREFIX = /^GOCSPX-/i;

/** Why `clientId` can't be a Google OAuth client ID, in words for the user, or null if it can. */
export function clientIdProblem(clientId: string): string | null {
  const id = cleanPasted(clientId);
  if (!id) return t("Paste the client ID. It's on the Google Cloud page that showed your new client.");
  if (SECRET_PREFIX.test(id)) return t("That looks like the client secret. The client ID is the longer one, ending in .apps.googleusercontent.com.");
  if (/\s/.test(id)) return t("The client ID is one word with no spaces. Use the copy button next to it on the Google Cloud page.");
  if (!/\.apps\.googleusercontent\.com$/.test(id)) return t("The client ID ends in .apps.googleusercontent.com. Check that all of it was copied.");
  if (!CLIENT_ID.test(id)) return t("That isn't a whole client ID. Copy it again with the copy button next to it.");
  return null;
}

/**
 * Why `clientSecret` can't be the client's secret, or null if it can. Empty is fine when
 * `saved` (the saved client's secret is kept).
 */
export function clientSecretProblem(clientSecret: string, saved: boolean): string | null {
  const secret = cleanPasted(clientSecret);
  if (!secret) return saved ? null : t("Paste the client secret too. It starts with GOCSPX- and is on the same page as the client ID.");
  if (/\.apps\.googleusercontent\.com$/.test(secret)) return t("That looks like the client ID. The client secret is the shorter one, starting with GOCSPX-.");
  if (/\s/.test(secret)) return t("The client secret is one word with no spaces. Use the copy button next to it on the Google Cloud page.");
  // Secrets made before 2022 don't start with GOCSPX-, but are as long.
  if (!/^[\w-]{20,}$/.test(secret)) return t("That isn't a whole client secret. Copy it again with the copy button next to it.");
  return null;
}
