import { mirrorConfig } from "../../mirror.config";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Icon } from "@/components/ui/icon";
import type { SkillsState } from "./model";
import type { ConflictState, ScanSnapshot } from "../../shared/conflicts";
import { verifiedDelivery } from "./conflict-details";

function recommendation(state: SkillsState | undefined, canonicalId: string) {
  if (!state) return { name: `/${canonicalId}`, available: true, reason: "" };
  if (state.project === null) return { name: `/${canonicalId}`, available: true, reason: "" };
  const skill = state.resolved.find((item) => item.canonicalId === canonicalId);
  if (!skill) {
    return { name: canonicalId, available: false, reason: "Scope availability has not been resolved." };
  }
  if (skill.conflict.internalDependencyFor.length > 0) {
    return {
      name: canonicalId,
      available: false,
      reason: `Available only as an internal dependency for ${skill.conflict.internalDependencyFor.join(", ")}.`,
    };
  }
  if (
    skill.active &&
    skill.bbName &&
    (skill.outcome === "canonical-selected" || skill.outcome === "alias-selected")
  ) {
    return { name: `/${skill.bbName}`, available: true, reason: "" };
  }
  if (skill.reason === "off-master") return { name: canonicalId, available: false, reason: `${mirrorConfig.identity.shortName} are off in this project.` };
  if (skill.reason === "off-explicit" || skill.reason === "off-inherited") {
    return { name: canonicalId, available: false, reason: "This skill is off in this project." };
  }
  // On, but not yet checked for same-name skills: the expected name is still the right advice.
  if (skill.outcome === "unknown") return { name: `/${canonicalId}`, available: true, reason: "" };
  if (skill.outcome === "yielded") return { name: canonicalId, available: false, reason: "Another plugin's skill uses this name." };
  return { name: canonicalId, available: false, reason: "This skill is unavailable in this project." };
}

function SkillExample({ skill }: { skill: ReturnType<typeof recommendation> }) {
  return (
    <>
      <code className="rounded bg-muted px-1 py-0.5 text-xs">{skill.name}</code>
      {!skill.available && (
        <span className="text-muted-foreground"> is unavailable here: {skill.reason.replace(/\.$/, "")}</span>
      )}
    </>
  );
}

const STEPS = mirrorConfig.startHere;

function StartSteps({ state }: { state?: SkillsState }) {
  const router = recommendation(state, STEPS.router);
  const define = recommendation(state, STEPS.define);
  const spec = recommendation(state, STEPS.spec);
  const plan = recommendation(state, STEPS.plan);
  const build = recommendation(state, STEPS.build);
  const review = recommendation(state, STEPS.review);
  return (
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>
          Not sure which skill fits? Ask <SkillExample skill={router} />. It maps the work in front of you to the right workflow.
        </li>
        <li>
          Before code: clarify the ask with <SkillExample skill={define} />, write it down with{" "}
          <SkillExample skill={spec} />, then break it into tasks with <SkillExample skill={plan} />.
        </li>
        <li>
          Build in thin slices with <SkillExample skill={build} /> and review with{" "}
          <SkillExample skill={review} /> before merging.
        </li>
      </ol>
  );
}

export function StartHere({
  dismissed,
  pending,
  onDismiss,
  state,
  conflicts,
  snapshot = null,
}: {
  dismissed: boolean;
  pending: boolean;
  onDismiss: () => void;
  state?: SkillsState;
  conflicts?: readonly ConflictState[];
  snapshot?: ScanSnapshot | null;
}) {
  if (dismissed) return null;
  const scopedState = state?.project && conflicts !== undefined
    ? { ...state, resolved: state.resolved.map<SkillsState["resolved"][number]>((skill) => {
        const conflict = conflicts.find((item) => item.canonicalId === skill.canonicalId);
        const available = conflict && verifiedDelivery(conflict, snapshot);
        return {
          ...skill,
          active: Boolean(available && conflict.effectiveName),
          bbName: available ? conflict.effectiveName : null,
          outcome: available ? conflict.outcome : "unknown",
          conflict: conflict && available ? conflict : {
            ...(conflict ?? skill.conflict),
            reason: "Delivery is unknown until a complete plugin scan is available.",
          },
        };
      }) }
    : state;
  return (
    <Card className="mt-4 space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium">Start here</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Addy Osmani&apos;s production-grade engineering workflows: define, plan, build, verify, review and ship.
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 text-muted-foreground"
          disabled={pending}
          aria-label="Dismiss getting started"
          onClick={onDismiss}
        >
          <Icon name="X" className="size-3.5" />
        </Button>
      </div>
      <StartSteps state={scopedState} />
      <p className="text-sm">
        Every skill starts on. Agents also pick skills up on their own when the work
        matches; turn off the ones you don&apos;t want below.
      </p>
      <p className="text-xs text-muted-foreground">
        Read the{" "}
        <a
          href={`${mirrorConfig.upstream.url}/blob/main/README.md`}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2"
        >
          upstream README
        </a>{" "}
        and{" "}
        <a
          href={mirrorConfig.mirror.compatUrl}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2"
        >
          compatibility notes
        </a>.
      </p>
      <p className="text-xs text-muted-foreground">
        Skills © {mirrorConfig.upstream.author}, MIT, from{" "}
        <a href={mirrorConfig.upstream.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">
          {mirrorConfig.upstream.repo}
        </a>. Packaged for bb by {mirrorConfig.mirror.maintainer}. Not affiliated with or endorsed by {mirrorConfig.upstream.author} or bb.
      </p>
    </Card>
  );
}
