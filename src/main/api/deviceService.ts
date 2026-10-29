import { formatDate, msg, msgn } from "../../shared/i18n";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { hostname } from "node:os";
import path from "node:path";
import type { DeviceRow, DevicesView } from "../../shared/types";
import { updateShared, writeAtomic } from "../files";
import { ApiError, type ApiClient } from "./apiClient";
import { backendNeeded } from "./backendNeeded";
import type { Device, DeviceList, DeviceRegistered, DeviceRemoved, RegisterDevice } from "./contract";

/** A random (version 4) UUID, as randomUUID makes. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Nothing known yet: signed out, or not asked. */
export const UNKNOWN_DEVICES: DevicesView = { state: "unknown", devices: [], limits: null, problem: null, notice: null };

export interface DeviceServiceOptions {
  /** Whether someone is signed in here: signed out, nothing is asked. */
  signedIn?: () => boolean;
  /** The app's version, which the backend keeps with the device. */
  appVersion?: string;
  platform?: NodeJS.Platform;
  /** This computer's name, as the account's list of computers shows it. */
  label?: () => Promise<string>;
}

/**
 * This installation of the app, as the backend counts it against the plan's devices: a random id
 * made the first time it is asked for and kept in userData/installation.json. Nothing about the
 * computer goes into it (no hardware or network ids), so it says nothing about who or where it is.
 * A copy of the app with its own userData is its own installation; the app, a spool runner and
 * command-line runs share userData, and so one installation.
 *
 * And the account's devices (docs/api-contract.md, the devices routes): this installation
 * registered when the Account card shows a signed-in account (a new one within the plan's
 * computers, at once), the account's computers listed, and one removed, which signs it out.
 * A display of the backend's answers: what this computer may do is the backend's to decide.
 */
export class DeviceService {
  private id: string | undefined;
  private view: DevicesView = UNKNOWN_DEVICES;
  private asking: Promise<DevicesView> | null = null;
  private name: Promise<string> | undefined;
  private readonly listeners = new Set<(view: DevicesView) => void>();

  constructor(
    private readonly userData: string,
    private readonly api: ApiClient | null = null,
    private readonly options: DeviceServiceOptions = {},
  ) {}

  get file(): string {
    return path.join(this.userData, "installation.json");
  }

  /**
   * The installation id: the saved one, or one made now and saved, whole, with the file's lock
   * held, as the app, a spool runner and command-line runs share userData and must agree on it.
   * One that can't be read (a damaged file) is made again.
   */
  installationId(): string {
    this.id ??= saved(this.file) ?? updateShared(this.file, () => saved(this.file) ?? make(this.file));
    return this.id;
  }

  /** Tells `listener` of each new view. */
  onChange(listener: (view: DevicesView) => void): void {
    this.listeners.add(listener);
  }

  /** The last view, without asking the backend. */
  last(): DevicesView {
    return this.view;
  }

  /**
   * Registers this installation and lists the account's computers: active (added now, or already);
   * refused for the plan's limit; or not now (the account's terms or state). Never throws: offline,
   * the view says so, and it is asked again the next time.
   */
  async current(): Promise<DevicesView> {
    if (!this.api || !this.options.signedIn?.()) return this.set(UNKNOWN_DEVICES);
    this.asking ??= this.registerAndList().finally(() => (this.asking = null));
    return this.asking;
  }

  /**
   * Removes one of the account's computers: it is signed out, and can come back only by signing in
   * again, within the plan's computers. An active one's removal is one of the plan's in 30 days;
   * past them, it throws, in words. A computer refused for the limit is registered again once one is removed.
   */
  async removeComputer(installationId: string): Promise<DevicesView> {
    const row = this.view.devices.find((device) => device.installationId === installationId);
    try {
      await this.remove(installationId);
    } catch (err) {
      if (err instanceof ApiError && err.code === "swap_limit_reached") {
        const allowed = this.view.limits?.swapsPer30Days ?? 2;
        throw new Error(msgn(allowed, "You've removed {n} computer in the last 30 days, the most your plan allows. You can remove another on {@day}.", "You've removed {n} computers in the last 30 days, the most your plan allows. You can remove another on {@day}.", { day: day(err.details.nextSwapAt) }));
      }
      if (!(err instanceof ApiError && err.code === "device_not_found")) throw new Error(problemOf(err));
    }
    const next = this.view.state === "limit" ? await this.registerAndList() : await this.listed(this.view);
    return this.set({ ...next, notice: row?.label ? msg("Removed {computer}. It's signed out of OneProfile.", { computer: row.label }) : msg("Removed the computer. It's signed out of OneProfile.") });
  }

  /** Forgets what was known: signed out, or this computer removed. */
  reset(): void {
    this.set(UNKNOWN_DEVICES);
  }

  /** POST /devices/register: this installation, ACTIVE for this sign-in, within the plan's devices. */
  async register(request: RegisterDevice): Promise<DeviceRegistered> {
    return backendNeeded(this.api).post("/devices/register", request);
  }

  /** GET /devices. */
  async list(): Promise<DeviceList> {
    return backendNeeded(this.api).get("/devices", { timeoutMs: 5000, retries: 1 });
  }

  /** DELETE /devices/{installationId}: within the plan's swaps a month; its sign-in ends at once. */
  async remove(installationId: string): Promise<DeviceRemoved> {
    return backendNeeded(this.api).delete(`/devices/${encodeURIComponent(installationId)}`);
  }

  private async registerAndList(): Promise<DevicesView> {
    try {
      const answer = await this.registerHere();
      if (answer?.device?.status !== "ACTIVE") throw new ApiError("invalid-response", msg("POST /devices/register answered no active device"));
      // Added by this registration (new, or taken by this sign-in): when it became active is when it was last seen.
      const added = typeof answer.device.verifiedAt === "string" && answer.device.verifiedAt === answer.device.lastSeenAt;
      return this.set(await this.listed({ state: "active", notice: added ? "This computer is added to your account." : null }));
    } catch (err) {
      return this.set(await this.refused(err));
    }
  }

  /** Registers this installation, as it is: its platform, the app's version and the computer's name. */
  private async registerHere(): Promise<DeviceRegistered> {
    return this.register({ platform: this.options.platform ?? process.platform, appVersion: this.options.appVersion ?? "0.0.0", ...(await this.label()) });
  }

  /** `base` with the account's computers and the plan's limits, as GET /devices lists them; as it was where that fails. */
  private async listed(base: Partial<DevicesView>): Promise<DevicesView> {
    const view = { ...UNKNOWN_DEVICES, ...base };
    try {
      const list = await this.list();
      const devices = (Array.isArray(list?.devices) ? list.devices : []).flatMap(rowOf);
      const limits = list?.limits;
      return {
        ...view,
        devices,
        limits: limits
          ? { maxDevices: limits.maxDevices, used: limits.used ?? devices.length, swapsPer30Days: limits.swapsPer30Days, swapsLeft: limits.swapsLeft, nextSwapAt: typeof limits.nextSwapAt === "string" ? limits.nextSwapAt : null }
          : null,
      };
    } catch {
      return view;
    }
  }

  /** What a registration refused says for the card. */
  private async refused(err: unknown): Promise<DevicesView> {
    if (err instanceof ApiError && err.kind === "http") {
      if (err.code === "device_limit_reached") return this.listed({ state: "limit" });
      if (err.code === "terms_required" || err.code === "account_disabled" || err.code === "account_expired" || err.code === "review_required") return { ...UNKNOWN_DEVICES, state: "unavailable" };
      // Its sign-in is over: the Backend signs it out here.
      if (err.code === "device_removed") return UNKNOWN_DEVICES;
    }
    return { ...UNKNOWN_DEVICES, problem: msg("OneProfile's server couldn't be reached to check this computer. It's asked again the next time.") };
  }

  private set(view: DevicesView): DevicesView {
    this.view = view;
    for (const listener of this.listeners) listener(view);
    return view;
  }

  private async label(): Promise<{ label?: string }> {
    this.name ??= (this.options.label ?? (() => computerName(this.options.platform ?? process.platform)))().catch(() => "");
    const label = (await this.name).trim().slice(0, 64);
    return label ? { label } : {};
  }
}

/** A listed device as the card shows it; nothing for one it can't show. */
function rowOf(device: Device): DeviceRow[] {
  if (typeof device?.installationId !== "string" || (device.status !== "ACTIVE" && device.status !== "PENDING")) return [];
  return [{ installationId: device.installationId, label: typeof device.label === "string" ? device.label : "", platform: typeof device.platform === "string" ? device.platform : "", status: device.status, current: device.current === true, lastSeenAt: typeof device.lastSeenAt === "string" ? device.lastSeenAt : null }];
}

/** A request's refusal, in words, where no more particular words fit. */
export function problemOf(err: unknown): string {
  if (err instanceof ApiError && (err.kind === "network" || err.kind === "timeout")) return msg("Can't reach OneProfile's server. Check your internet connection and try again.");
  if (err instanceof ApiError && err.code === "device_removed") return msg("This computer was removed from your account.");
  return msg("That didn't work. Try again in a moment.");
}

function day(value: unknown): string {
  const at = typeof value === "string" ? new Date(value) : null;
  return at && !Number.isNaN(at.getTime()) ? formatDate(at, { month: "short", day: "numeric" }) : msg("a later day");
}

/** This computer's name, as its owner named it: macOS's Computer Name ("Sam's MacBook Pro"), or its host name. */
export async function computerName(platform: NodeJS.Platform): Promise<string> {
  if (platform === "darwin") {
    const named = await new Promise<string>((resolve) => execFile("/usr/sbin/scutil", ["--get", "ComputerName"], { timeout: 3000, encoding: "utf8" }, (err, stdout) => resolve(err ? "" : stdout.trim())));
    if (named) return named;
  }
  // A host name's first label: SAMS-PC, not SAMS-PC.home.lan.
  return hostname().split(".")[0] ?? "";
}

function saved(file: string): string | undefined {
  try {
    const { id } = JSON.parse(readFileSync(file, "utf8")) as { id?: unknown };
    return typeof id === "string" && UUID.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

function make(file: string): string {
  const id = randomUUID();
  writeAtomic(file, `${JSON.stringify({ id, createdAt: new Date().toISOString() }, null, 2)}\n`);
  return id;
}
