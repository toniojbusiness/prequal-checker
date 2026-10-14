import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { updateShared, writeAtomic } from "../files";
import type { ApiClient } from "./apiClient";
import { backendNeeded } from "./backendNeeded";
import type { DeviceList, DeviceRegistered, DeviceRemoved, RegisterDevice } from "./contract";

/** A random (version 4) UUID, as randomUUID makes. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * This installation of the app, as the backend counts it against the plan's devices: a random id
 * made the first time it is asked for and kept in userData/installation.json. Nothing about the
 * computer goes into it (no hardware or network ids), so it says nothing about who or where it is.
 * A copy of the app with its own userData is its own installation. And the account's devices
 * (docs/api-contract.md, Phase 5): registering this one, listing them, removing one.
 */
export class DeviceService {
  private id: string | undefined;

  constructor(
    private readonly userData: string,
    private readonly api: ApiClient | null = null,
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

  /** Registers this installation: 202 with the code emailed for a new one, then again with `code`. */
  async register(request: RegisterDevice): Promise<DeviceRegistered> {
    return backendNeeded(this.api).post("/devices/register", request);
  }

  async list(): Promise<DeviceList> {
    return backendNeeded(this.api).get("/devices");
  }

  /** Removes a device, within the plan's swaps a month; its sign-in ends at once. */
  async remove(installationId: string): Promise<DeviceRemoved> {
    return backendNeeded(this.api).delete(`/devices/${encodeURIComponent(installationId)}`);
  }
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
