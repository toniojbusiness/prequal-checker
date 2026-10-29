import { msg } from "../shared/i18n";
import { randomUUID } from "node:crypto";
import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import type { ReportApp, ReportPreview } from "../shared/types";
import { buildReport, previewOf, type ReportBody, type ScrubContext } from "./report";

/** How many prepared reports are kept for Send: the last few previews, as the note is typed. */
const KEPT = 5;

/**
 * The Report a problem dialog (report.ts), from the sidebar's own page only but on every screen,
 * signed in or not (the sign-in, account and Update required screens too): a report prepared for
 * the note as typed, shown whole, then sent as it was shown. The page sends only its note and the
 * id of the report it showed: what is sent is made and kept here.
 */
export function registerReportIpc(
  fromSidebar: (event: IpcMainInvokeEvent | IpcMainEvent) => void,
  deps: {
    app: () => ReportApp;
    /** The logs to send a part of, now. */
    files: () => string[];
    /** What is taken out of them, now: the profiles' saved values among it. */
    context: () => ScrubContext;
    /** The email of the account signed in, which the report goes with; null signed out. */
    account: () => string | null;
    send: (body: ReportBody) => Promise<string>;
    /** The dialog opened or closed. */
    shown: (open: boolean) => void;
  },
): void {
  const prepared = new Map<string, ReportBody>();
  ipcMain.handle("report:prepare", (event, note: unknown): ReportPreview => {
    fromSidebar(event);
    const body = buildReport({ note: typeof note === "string" ? note : "", app: deps.app(), files: deps.files(), context: deps.context() });
    const id = randomUUID();
    prepared.set(id, body);
    for (const old of [...prepared.keys()].slice(0, -KEPT)) prepared.delete(old);
    return previewOf(id, body, deps.account());
  });
  ipcMain.handle("report:send", async (event, id: unknown): Promise<string> => {
    fromSidebar(event);
    const body = typeof id === "string" ? prepared.get(id) : undefined;
    if (!body) throw new Error(msg("The report changed: look at what is sent again, then send it."));
    const said = await deps.send(body);
    prepared.clear();
    return said;
  });
  ipcMain.on("report:shown", (event, open: unknown) => {
    fromSidebar(event);
    deps.shown(open === true);
  });
}
