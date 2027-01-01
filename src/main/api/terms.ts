import type { AccountDocument, TermsChange } from "../../shared/types";
import terms from "../../../config/terms.json";
import type { BackendConfig } from "./config";

/**
 * The terms of service and privacy policy, from config/terms.json, the one place they are written:
 * the version the backend asks for, and where the documents are under each environment's downloads
 * URL (its CloudFront distribution). The backend is built with the same file.
 */
export const TERMS: { version: string; siteOutcomes: string; hardPull: string; welcomeOffers: string; documents: { termsOfService: string; privacyPolicy: string } } = terms;

/**
 * Whether an account that accepted the terms `accepted` (null for none known) agreed to its app
 * telling the backend how its runs' sites ended: TERMS.siteOutcomes' version or a later one, whose
 * privacy policy says so. Versions are a year and month, so they compare as text.
 */
export function agreesToOutcomes(accepted: string | null): boolean {
  return accepted !== null && accepted >= TERMS.siteOutcomes;
}

/**
 * Whether an account that accepted the terms `accepted` agreed to a privacy policy that says what
 * Welcome offers reads in Gmail: TERMS.welcomeOffers' version or a later one.
 */
export function agreesToWelcome(accepted: string | null): boolean {
  return accepted !== null && accepted >= TERMS.welcomeOffers;
}

/**
 * What changed between the version an account accepted (`accepted`) and the one asked for now
 * (`current`), for the screen asking for it to say, oldest first: "site-outcomes" across
 * TERMS.siteOutcomes, "hard-pull" across TERMS.hardPull, "welcome-offers" across TERMS.welcomeOffers. None for a first acceptance (nothing it
 * changed from), or a change neither says.
 */
export function termsChanges(accepted: string | null, current: string): TermsChange[] {
  if (accepted === null) return [];
  const across = (version: string) => accepted < version && current >= version;
  return [...(across(TERMS.siteOutcomes) ? ["site-outcomes" as const] : []), ...(across(TERMS.hardPull) ? ["hard-pull" as const] : []), ...(across(TERMS.welcomeOffers) ? ["welcome-offers" as const] : [])];
}

/**
 * Where `document` is published for the backend this build was made for (`<downloadsUrl>/legal/...`),
 * opened in the browser, never in the app; null for a backend whose entry has no downloads URL.
 */
export function documentUrl(document: AccountDocument, config: BackendConfig): string | null {
  if (config.state !== "configured" || !config.downloadsUrl) return null;
  return `${config.downloadsUrl}/${document === "terms" ? TERMS.documents.termsOfService : TERMS.documents.privacyPolicy}`;
}
