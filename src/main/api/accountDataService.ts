import { msg } from "../../shared/i18n";
import { ApiError, type ApiClient } from "./apiClient";
import type { AuthService } from "./authService";

/** What the card says once this computer deleted the account. */
export const DELETED_NOTICE = msg("Your OneProfile account is deleted. Stripe keeps its record of your payments, as the law requires.");

/**
 * The account's data, as its owner asks for it (docs/api-contract.md, GET /account/data and DELETE
 * /account): everything the backend holds about it, downloaded as a file to keep; and the account
 * deleted, with its password typed again, which the app proves with a sign-in of its own
 * (AuthService.confirmPassword) whose token alone the deletion is asked with. Once deleted, the
 * sign-in here ends and this computer's remembered device of the account is forgotten.
 */
export class AccountDataService {
  constructor(
    private readonly api: ApiClient | null,
    private readonly auth: Pick<AuthService, "signedIn" | "confirmPassword" | "dropProof" | "accountDeleted">,
  ) {}

  /** Everything the backend holds about the account, as GET /account/data answers it. */
  async download(): Promise<Record<string, unknown>> {
    const api = this.ready();
    try {
      return await api.get<Record<string, unknown>>("/account/data", { timeoutMs: 20_000, retries: 1 });
    } catch (err) {
      throw new Error(refusal(err, msg("Your data couldn't be downloaded")), { cause: err });
    }
  }

  /**
   * Deletes the account, once `password` (and the authenticator's `code`, if it asks for one) proves
   * it is the owner's: "code" where it asks for the code. Deleted, the sign-in here ends with
   * DELETED_NOTICE; otherwise it goes on as it was, the proof's own sign-in ended.
   */
  async deleteAccount(password: string, code = ""): Promise<"deleted" | "code"> {
    const api = this.ready();
    const proof = await this.auth.confirmPassword(password, code);
    if (proof === "code") return "code";
    try {
      await api.delete("/account", { token: proof.accessToken, timeoutMs: 30_000 });
    } catch (err) {
      await this.auth.dropProof(proof);
      throw new Error(refusal(err, msg("Your account couldn't be deleted")), { cause: err });
    }
    this.auth.accountDeleted(DELETED_NOTICE);
    return "deleted";
  }

  private ready(): ApiClient {
    if (!this.api) throw new Error(msg("This build of the app has no backend."));
    if (!this.auth.signedIn()) throw new Error(msg("Sign in first."));
    return this.api;
  }
}

/** Why the request failed, in words, after `what`. */
function refusal(err: unknown, what: string): string {
  if (!(err instanceof ApiError)) return msg("{@what}. Try again.", { what });
  if (err.kind === "network" || err.kind === "timeout") return msg("{@what}: OneProfile's server can't be reached. Check your internet connection and try again.", { what });
  if (err.code === "owner_cannot_delete") return msg("The owner's account can't be deleted from the app.");
  if (err.code === "recent_sign_in_required") return msg("{@what}: the password check took too long. Try again.", { what });
  if (err.code === "signed_out" || err.code === "account_deleted" || err.code === "device_removed") return msg("{@what}: this computer is signed out of it.", { what });
  return msg("{@what}: the server had a problem. Try again in a minute: a deletion that started finishes then.", { what });
}
