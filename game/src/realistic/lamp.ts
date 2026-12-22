import { REALISTIC_ENABLED } from "../flags";

/** Street lamps: warm white by default, old orange sodium in the realistic style. */
export const LAMP_GLSL = REALISTIC_ENABLED ? "vec3(1.0, 0.5, 0.17) * 0.9" : "vec3(1.0, 0.68, 0.36)";
export const SKY_FILL = REALISTIC_ENABLED ? "0.2" : "2.2";
