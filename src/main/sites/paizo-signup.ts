import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/**
 * Paizo's own store: its sign-in page's "Create New Account" button first asks the date of birth
 * in three unlabelled lists (month, day and year, told apart here by their options) and
 * "Continue", then shows the create form; its create button makes the account.
 */
export default {
  kind: "signup",
  id: "paizo-signup",
  name: "Paizo",
  startUrl: "https://paizo.com/cgi-bin/WebObjects/Store.woa/wa/DirectAction/signIn?path=paizo/account",
  allowedDomains: ["paizo.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    await cdp.waitFor('input[name="zzz"]', 30_000);
    await clickButton(cdp, /^create new account$/i);
    await cdp.waitFor("select", 30_000);
    const lists = await cdp.evaluate<Array<{ name: string; options: string[] }>>(
      `[...document.querySelectorAll("select")].filter((s) => s.offsetParent).map((s) => ({ name: s.name, options: [...s.options].map((o) => o.text.trim().toLowerCase()) }))`,
    );
    const [year, month, day] = ctx.profile.dateOfBirth.split("-") as [string, string, string];
    for (const list of lists) {
      const want = list.options.includes(year)
        ? [year]
        : list.options.some((o) => MONTHS.includes(o) || o.startsWith("jan")) || list.options.length <= 13
          ? [MONTHS[Number(month) - 1]!, MONTHS[Number(month) - 1]!.slice(0, 3), month, String(Number(month))]
          : [day, String(Number(day))];
      const pick = want.find((w) => list.options.includes(w));
      if (pick) await cdp.select(`select[name="${list.name}"]`, pick);
    }
    ctx.log("Date of birth picked");
    await clickButton(cdp, /^continue$/i);
    await cdp.waitFor('input[type="password"]', 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^(create (new )?account|create|submit|continue)$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
