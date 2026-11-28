/** Who may change whom from the Users screen (password, enable/disable). */
export type TargetAccessInput = {
  actorIsRoot: boolean;
  actorIsSuper: boolean;
  targetIsRoot: boolean;
  targetIsSuper: boolean;
};

/** Returns why the change is refused, or null when it is allowed. */
export function targetChangeBlocker(input: TargetAccessInput): string | null {
  if (input.targetIsRoot && !input.actorIsRoot)
    return "Only the owner can change the owner account";
  if (input.targetIsSuper && !input.actorIsSuper) {
    return "Only a Super Admin can change another Super Admin";
  }
  return null;
}
