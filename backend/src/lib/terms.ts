import terms from "../../../config/terms.json" with { type: "json" };

/**
 * The terms of service and privacy policy version every account must have accepted, from
 * config/terms.json (the one place it is written; the app links the documents from the same file).
 * A new version is a deploy: each account is then asked for it at its next sign-in.
 */
export const CURRENT_TERMS: string = terms.version;

/**
 * The first version whose privacy policy says a customer's app tells the backend how its runs'
 * sites ended (config/terms.json's siteOutcomes): POST /site-outcomes takes them only from an
 * account that accepted it or a later one, as the app sends them only then.
 */
export const SITE_OUTCOMES_TERMS: string = terms.siteOutcomes;

/** Whether an account that accepted `accepted` agreed to its sites' outcomes being sent. Versions are a year and month, so they compare as text. */
export function agreesToOutcomes(accepted: string | undefined): boolean {
  return accepted !== undefined && accepted >= SITE_OUTCOMES_TERMS;
}

/** Where the documents are: under this environment's downloads URL (DOWNLOADS_URL, the stack's distribution), at config/terms.json's paths. */
export function termsDocuments(env: NodeJS.ProcessEnv = process.env): { termsOfService: string; privacyPolicy: string } | undefined {
  const base = env.DOWNLOADS_URL?.replace(/\/+$/, "");
  if (!base) return undefined;
  return { termsOfService: `${base}/${terms.documents.termsOfService}`, privacyPolicy: `${base}/${terms.documents.privacyPolicy}` };
}

/** An account's terms, as GET /me answers them: the current version, the one it accepted (null for none), and where the documents are. */
export function termsOf(accepted: string | undefined): { current: string; accepted: string | null; documents?: { termsOfService: string; privacyPolicy: string } } {
  const documents = termsDocuments();
  return { current: CURRENT_TERMS, accepted: accepted ?? null, ...(documents ? { documents } : {}) };
}
