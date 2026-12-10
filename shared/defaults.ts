import type { CatalogSkill } from "./catalog.ts";
import type { ArrivalChoice, Choice, GlobalState, ProjectState, ResolvedSkill } from "./state.ts";

export interface DefaultChoiceInput {
  skill: Pick<CatalogSkill, "canonicalId" | "defaultEnabled">;
  global: GlobalState;
  project: ProjectState | null;
  arrivalChoice: ArrivalChoice | null;
}

export interface DefaultChoiceResult {
  choice: Choice;
  choiceSource: ResolvedSkill["choiceSource"];
}

export type DefaultChoiceResolver = (input: DefaultChoiceInput) => DefaultChoiceResult;

/** Project choice, then global choice, then the arrival policy's choice, then the skill default. */
export const resolveDefaultChoice: DefaultChoiceResolver = ({ skill, global, project, arrivalChoice }) => {
  if (project?.mode === "custom" && Object.hasOwn(project.skills, skill.canonicalId)) {
    return { choice: project.skills[skill.canonicalId], choiceSource: "project" };
  }
  if (Object.hasOwn(global.skills, skill.canonicalId)) {
    return { choice: global.skills[skill.canonicalId], choiceSource: "global" };
  }
  if (arrivalChoice !== null) {
    return { choice: arrivalChoice.choice, choiceSource: "arrival" };
  }
  return { choice: skill.defaultEnabled ? "on" : "off", choiceSource: "default" };
};
