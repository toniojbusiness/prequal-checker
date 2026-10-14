import path from "node:path";
import type { Vault } from "../profiles";
import { ApiClient } from "./apiClient";
import { AuthService } from "./authService";
import { type BackendConfig, builtBackend } from "./config";
import type { Me } from "./contract";
import { DeviceService } from "./deviceService";
import { machineKeyReader } from "./machineKey";
import { ProfileService } from "./profileService";
import { SessionService } from "./sessionService";
import { SitesService } from "./sitesService";
import { StatusService } from "./statusService";
import { SubscriptionService } from "./subscriptionService";

export interface BackendOptions {
  /** Where the installation id and the sign-in are kept: the app's real userData, which command-line, --isolated and spool runs share. */
  userData: string;
  /** What encrypts the sign-in: the OS key (safeStorage), as the profiles' files are. */
  vault: Vault;
  /** The app's version, in the requests' User-Agent. */
  appVersion: string;
  /** The backend to use: the one the build was made for, by default. */
  config?: BackendConfig;
  /** This computer's machine key: the operating system's machine id's (machineKey.ts), by default. */
  machineKey?: () => Promise<string | null>;
  /** This computer's name, for the account's list of computers: its own (deviceService.ts), by default. */
  computerName?: () => Promise<string>;
  fetch?: typeof fetch;
}

/**
 * The app's backend (docs/aws-architecture.md) and every part of the app that talks to it, a
 * service a file: signing in, the subscription, this installation and the account's devices, the
 * session, the site catalog, profiles, and the status line. Nothing here runs until asked: the
 * app starts and works as it always has, with no backend configured or none reachable, and
 * nothing it does yet depends on one.
 *
 * Any answer that says this computer was removed from the account (403 device_removed, or GET /me's
 * device REMOVED) signs it out here, whichever service asked.
 */
export class Backend {
  readonly config: BackendConfig;
  readonly auth: AuthService;
  /** Null while the build names no backend. */
  readonly api: ApiClient | null;
  readonly subscription: SubscriptionService;
  readonly device: DeviceService;
  readonly session: SessionService;
  readonly sites: SitesService;
  readonly profiles: ProfileService;
  readonly status: StatusService;

  constructor(options: BackendOptions) {
    this.config = options.config ?? builtBackend();
    const userAgent = `OneProfile/${options.appVersion} (${process.platform}; ${process.arch})`;
    this.auth = new AuthService({ config: this.config, file: path.join(options.userData, "auth.json"), vault: options.vault, api: () => this.api, userAgent });
    this.api =
      this.config.state === "configured"
        ? new ApiClient({
            baseUrl: this.config.apiUrl,
            token: () => this.auth.accessToken(),
            installationId: () => this.device.installationId(),
            machineKey: options.machineKey ?? machineKeyReader(),
            userAgent,
            observe: ({ path, code, body }) => {
              if (code === "device_removed" || (path === "/me" && (body as Me | undefined)?.device?.status === "REMOVED")) this.auth.removedHere();
            },
            ...(options.fetch ? { fetch: options.fetch } : {}),
          })
        : null;
    this.subscription = new SubscriptionService(this.api, this.auth);
    this.device = new DeviceService(options.userData, this.api, { signedIn: () => this.auth.signedIn(), appVersion: options.appVersion, ...(options.computerName ? { label: options.computerName } : {}) });
    // Signed out, however (here, elsewhere, or removed), the devices known are another account's.
    this.auth.onChange((view) => {
      if (!view.email) this.device.reset();
    });
    this.session = new SessionService(this.api);
    this.sites = new SitesService(this.api);
    this.profiles = new ProfileService(this.api, () => this.auth.signedIn());
    this.status = new StatusService(this.config, this.api);
  }
}
