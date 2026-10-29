import { msg } from "../../shared/i18n";
import type { ReportBody } from "../report";
import { ApiError, type ApiClient } from "./apiClient";
import type { ReportSent } from "./contract";

/** How long sending a report may take: up to the backend's most, on a slow connection. */
const SEND_TIMEOUT_MS = 30_000;

/**
 * Sending a problem report (docs/api-contract.md, POST /reports and POST /reports/signed-out),
 * from any screen: signed in, with the account (POST /reports); signed out, or where the sign-in no
 * longer gives a token the API takes, without one (POST /reports/signed-out, through a client that
 * sends no token), with this installation's id. What is sent is report.ts', scrubbed already.
 */
export class ReportService {
  constructor(
    /** The API with the account's token, as every signed-in request goes. */
    private readonly api: ApiClient | null,
    /** The API without a token: the signed-out route's. */
    private readonly open: ApiClient | null,
    private readonly options: { signedIn: () => boolean; installationId: () => string },
  ) {}

  /** Sends `body`: what to tell the user. A refusal throws, in words. */
  async send(body: ReportBody): Promise<string> {
    if (!this.api || !this.open) throw new Error(msg("This build of OneProfile has no server to send a report to."));
    try {
      if (this.options.signedIn()) {
        try {
          return thanks(await this.api.post<ReportSent>("/reports", body, { timeoutMs: SEND_TIMEOUT_MS }));
        } catch (err) {
          // A sign-in whose token can't be had or isn't taken any more still reports, as signed out.
          if (err instanceof ApiError && !(err.kind === "http" && err.status === 401)) throw err;
        }
      }
      return thanks(await this.open.post<ReportSent>("/reports/signed-out", { ...body, installationId: this.options.installationId() }, { timeoutMs: SEND_TIMEOUT_MS }));
    } catch (err) {
      throw new Error(problemOf(err));
    }
  }
}

/** What the user is told of a report sent: thanks, and its reference, which the owner's Reports panel shows. */
function thanks(answer: ReportSent | undefined): string {
  const id = typeof answer?.report?.reportId === "string" ? answer.report.reportId.slice(0, 8).toUpperCase() : null;
  return id ? msg("Thanks. Your report was sent: its reference is {id}. We'll look into it.", { id }) : msg("Thanks. Your report was sent. We'll look into it.");
}

/** A report that couldn't be sent, in words. */
function problemOf(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.kind === "network" || err.kind === "timeout") return msg("Can't reach OneProfile's server. Check your internet connection and try again.");
    if (err.code === "reports_limit") return msg("That's the most problem reports for today from this computer. Try again tomorrow.");
    if (err.code === "report_too_large") return msg("The report is too big to send. Try again with a shorter note.");
    if (err.status === 429) return msg("Too many reports are being sent right now. Try again in a minute.");
  }
  return msg("The report couldn't be sent. Try again in a moment.");
}
