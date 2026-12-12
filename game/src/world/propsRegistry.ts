// The live Props instance, kept apart so seats and thinSolids need not import props.ts. props.ts re-exports it.
import type { Props } from "./props";

export const propsRegistry: { current: Props | null } = { current: null };
