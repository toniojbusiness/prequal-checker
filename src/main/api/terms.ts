import type { AccountDocument } from "../../shared/types";
import terms from "../../../config/terms.json";
import type { BackendConfig } from "./config";

/**
 * The terms of service and privacy policy, from config/terms.json, the one place they are written:
 * the version the backend asks for, and where the documents are under each environment's downloads
 * URL (its CloudFront distribution). The backend is built with the same file.
 */
export const TERMS: { version: string; documents: { termsOfService: string; privacyPolicy: string } } = terms;

/**
 * Where `document` is published for the backend this build was made for (`<downloadsUrl>/legal/...`),
 * opened in the browser, never in the app; null for a backend whose entry has no downloads URL.
 */
export function documentUrl(document: AccountDocument, config: BackendConfig): string | null {
  if (config.state !== "configured" || !config.downloadsUrl) return null;
  return `${config.downloadsUrl}/${document === "terms" ? TERMS.documents.termsOfService : TERMS.documents.privacyPolicy}`;
}
