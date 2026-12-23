import type { NetStatus } from "../net/client";
import type { report } from "./report";

const SHADERS_PER_CHECK = 3;
export const NO_ROOM_MS = 60_000;

/** The parts of three's WebGLProgram that are read here; its types leave some of them out. */
export interface ProgramLike {
  id: number;
  name: string;
  program: unknown;
  isReady?(): boolean;
}

type Gl = Pick<WebGL2RenderingContext, "LINK_STATUS" | "getProgramParameter" | "getProgramInfoLog" | "isContextLost">;

export class FaultWatch {
  private readonly seen = new Set<number>();
  private aloneFrom: number | null = null;
  private roomSaid = false;

  private readonly tell: typeof report;

  constructor(tell: typeof report) {
    this.tell = tell;
  }

  /** The game does not ask whether a shader was built, as asking right away stalls the start: a few are asked now and then instead. */
  shaders(gl: Gl, programs: readonly ProgramLike[]): void {
    if (gl.isContextLost()) return;
    let asked = 0;
    for (const p of programs) {
      if (asked >= SHADERS_PER_CHECK) return;
      if (this.seen.has(p.id) || p.isReady?.() === false) continue;
      this.seen.add(p.id);
      asked++;
      if (gl.getProgramParameter(p.program as WebGLProgram, gl.LINK_STATUS)) continue;
      this.tell("shader", `${p.name || "shader"} did not build: ${gl.getProgramInfoLog(p.program as WebGLProgram) ?? ""}`);
    }
  }

  room(wanted: boolean, status: NetStatus, now: number): void {
    if (!wanted || status === "online") {
      this.aloneFrom = null;
      return;
    }
    this.aloneFrom ??= now;
    if (this.roomSaid || now - this.aloneFrom < NO_ROOM_MS) return;
    this.roomSaid = true;
    this.tell("room", `no room for a minute (${status})`);
  }
}
