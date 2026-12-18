import type { Profile, YoloScope } from "./types";

/**
 * The Profile check (docs/profile-check.md): before a run starts, which of a profile's details are
 * missing or unusable, and how many of the run's sites would stop and wait for the user for each.
 * It names details and counts sites; it never holds a profile value.
 */

/** What a check is asked about: the sites a YOLO run would take, or every site the profile has left to run. */
export interface ProfileCheckAsk {
  /** The run's scope, as its confirmation picked it; null for every site the profile hasn't done. */
  scope: YoloScope | null;
  /** The run takes the sites done or with an account too. */
  includeDone: boolean;
  /** An Everything run that takes the Hard pull applications. */
  hardPull: boolean;
  /** The profile's id; null for the one in use. */
  profile: string | null;
}

/** A profile detail the editor has a box for, by the box's name. */
export type CheckedField = Exclude<keyof Profile, "savedAnswers" | "siteQuestions" | "siteQuestionsListed" | "sitePasswords">;

/** One detail to fix, and how many of the run's sites need it. */
export interface ProfileCheckItem {
  /** A box of the profile editor, or an unanswered question under its Site questions. */
  target: { kind: "field"; field: CheckedField } | { kind: "question"; site: string; siteName: string; question: string };
  /** Nothing saved for it, or a saved value in a shape sites turn down. Never the value. */
  problem: "empty" | "unusable";
  sites: number;
}

export interface ProfileCheck {
  /** The details to fix, the one most sites need first. Empty when nothing is missing. */
  items: ProfileCheckItem[];
  /** How many of the run's sites would stop for at least one of them. */
  sites: number;
}
