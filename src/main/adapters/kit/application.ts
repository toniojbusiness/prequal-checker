import { fillSteps, type FillOutcome, type StepRules } from "../stepFiller";
import type { AdapterContext } from "../types";

/** The words applications move between steps with. Never one that submits, applies or agrees. */
export const APPLICATION_NEXT = /^(next|continue|next step|save (and|&) continue|continue to next step)$/i;

/**
 * The final button of an application: never clicked (StepRules.hardPull), only known, so the step
 * that shows it is the one the run stops on. Not "Apply now", which a card's own page shows to start
 * the application: a site whose last button says it names it in its own `submit`.
 */
export const APPLICATION_SUBMIT = /^(submit|submit (my |your )?application|(i )?agree (and|&) submit|accept (and|&) submit|agree (and|&) continue|sign (and|&) submit|review (and|&) submit|complete (my |your )?application)$/i;

/**
 * A hard-pull credit application filled from the profile (HardPullAdapter): each step's `next`
 * until the first step that may send the application (StepRules.hardPull's application guard),
 * which is filled and left for the user to review and submit; a test run stops before filling it.
 * Nothing that submits or agrees to it is ever clicked, in any mode, whatever `rules` say: `next`
 * may not match a button that does (APPLICATION_BUTTON's words), checked here before the run starts.
 */
export function fillApplication(ctx: AdapterContext, rules: Partial<StepRules> = {}): Promise<FillOutcome> {
  const next = rules.next ?? APPLICATION_NEXT;
  const submit = rules.submit ?? APPLICATION_SUBMIT;
  for (const text of ["Submit", "Submit application", "Apply", "Apply now", "I agree and submit", "Agree & Continue", "Accept and submit", "Sign and submit", "Confirm", "Finish", "Complete application"]) {
    if (next.test(text)) throw new Error(`An application's next pattern matches "${text}", which may send it: ${next.source}`);
  }
  return fillSteps(ctx, { maxSteps: 15, ...rules, next, submit, hardPull: true });
}
