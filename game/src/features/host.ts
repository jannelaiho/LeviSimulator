import type { PisteData } from "../types";
import type { SimState } from "../sim";
import type { AppContext, Feature, FrameHookOptions, FrameInfo, FramePhase, Handles, TickInfo, TickPhase } from "./context";
import { fileOrder } from "./pick";
import { insertByPlace, type Placed, setPlace } from "./place";
import { diagnose, nextReady, topoOrder } from "./resolve";

export type CoreServices = Omit<
  AppContext,
  | "get"
  | "maybe"
  | "provide"
  | "onFrame"
  | "onTick"
  | "onPromptOverride"
  | "onPromptNote"
  | "onPisteName"
  | "onWorldLive"
  | "debug"
  | "debugGlobal"
  | "onDispose"
>;

interface Hook<A> extends Placed {
  turn: number;
  id: string;
  after: readonly string[];
  fn: (a: A) => void;
}

interface Asked<T> extends Placed {
  fn: (s: SimState) => T | null;
}

/** A moment of the start at which a feature could have mounted: before the feature of `file` did, or (`null`) when none was ready any more. */
interface Opening extends Placed {
  file: string | null | undefined;
  last?: boolean;
}

const LATE_ROOM = 4096;

const firstText = (from: readonly Asked<string>[], s: SimState): string | null => {
  for (const f of from) {
    const t = f.fn(s);
    if (t !== null) return t;
  }
  return null;
};

export class FeatureHost {
  private readonly features: Feature[] = [];
  private readonly byId = new Map<string, Feature>();
  private readonly handles = new Map<string, unknown>();
  private readonly mounted = new Set<string>();
  private readonly frameHooks = new Map<FramePhase, Hook<FrameInfo>[]>();
  private readonly tickHooks = new Map<TickPhase, Hook<TickInfo>[]>();
  private readonly prompts: Asked<string>[] = [];
  private readonly notes: Asked<string>[] = [];
  private readonly pistes: Asked<PisteData>[] = [];
  private readonly settledAt = new Map<string, number>();
  private readonly openings: Opening[] = [];
  private places = 0;
  private at = 0;
  private lateMounts = 0;
  private hookTurn = 0;
  private readonly live: (() => boolean)[] = [];
  private readonly debugProps: [string, unknown][] = [];
  private readonly debugGlobals: [string, unknown][] = [];
  private readonly disposers: (() => void)[] = [];
  private mounting = false;
  private published: { levi: Record<string, unknown> | null } | null = null;
  readonly log: string[] = [];

  constructor(
    features: readonly Feature[],
    private readonly core: CoreServices,
  ) {
    this.enlist(features);
  }

  start(): void {
    this.mountReady();
  }

  /**
   * Mounts features whose code came after `finish()`. Each gets the place in the start order that it would have had at the start,
   * between the two features it would have mounted between, and what it registers is sorted in there. One without a `file` comes last.
   */
  add(features: readonly Feature[]): void {
    this.enlist(features);
    let behindAll = false;
    this.mounting = true;
    try {
      for (const opening of [...this.openings, { place: this.places + 1, file: null, last: true }]) {
        for (let f = this.readyAt(features, opening); f; f = this.readyAt(features, opening)) {
          if (++this.lateMounts >= LATE_ROOM) throw new Error(`more than ${LATE_ROOM} features after the start`);
          behindAll ||= opening.last === true;
          this.mount(f, opening.place - 1 + this.lateMounts / LATE_ROOM);
        }
      }
    } finally {
      this.mounting = false;
      if (behindAll) this.places++;
      this.stand(this.places);
    }
    this.checkMounted();
  }

  provide<K extends keyof Handles>(name: K, value: Handles[K]): void {
    if (this.handles.has(name)) throw new Error(`"${name}" is published twice`);
    if (this.byId.has(name)) throw new Error(`"${name}" is a feature id: the feature publishes it`);
    this.publish(name, value);
    this.mountReady();
  }

  get<K extends keyof Handles>(name: K): Handles[K] {
    if (!this.handles.has(name)) throw new Error(`"${name}" is not published yet: list it in the feature's \`after\``);
    return this.handles.get(name) as Handles[K];
  }

  maybe<K extends keyof Handles>(name: K): Handles[K] | undefined {
    return this.handles.get(name) as Handles[K] | undefined;
  }

  require(...ids: string[]): void {
    for (const id of ids) {
      const f = this.byId.get(id);
      if (!f) throw new Error(`main.ts requires unknown feature "${id}"`);
      if (f.enabled && !this.mounted.has(id))
        throw new Error(
          `main.ts requires feature "${id}" here, but it is not mounted yet (waiting for: ${f.after.filter((a) => !this.settled(a)).join(", ")})`,
        );
    }
  }

  private enlist(features: readonly Feature[]): void {
    for (const f of features) {
      if (this.byId.has(f.id)) throw new Error(`feature "${f.id}" is defined twice`);
      this.byId.set(f.id, f);
      this.features.push(f);
    }
  }

  private checkMounted(): void {
    const stuck = this.features.filter((f) => f.enabled && !this.mounted.has(f.id));
    if (stuck.length) {
      const known = new Set<string>([...this.handles.keys(), ...this.byId.keys()]);
      throw new Error(`features could not mount: ${diagnose(stuck, known)}`);
    }
  }

  finish(levi: Record<string, unknown> | null): void {
    this.checkMounted();
    if (!this.core.debugOn) return;
    this.published = { levi };
    for (const [k, v] of this.debugGlobals) this.publishGlobal(k, v);
    for (const [k, v] of this.debugProps) this.publishProp(k, v);
    this.publishGlobal("__leviFeatures", this.log);
  }

  // code that loads after the start registers late, so publish straight away from then on
  private publishProp(name: string, value: unknown): void {
    if (!this.published) this.debugProps.push([name, value]);
    else if (this.published.levi) this.published.levi[name] = value;
  }

  private publishGlobal(name: string, value: unknown): void {
    if (!this.published) this.debugGlobals.push([name, value]);
    else Object.assign(window, { [name]: value });
  }

  frame(phase: FramePhase, info: FrameInfo): void {
    const hooks = this.frameHooks.get(phase);
    if (hooks) this.run(hooks, info);
  }

  tick(phase: TickPhase, info: TickInfo): void {
    const hooks = this.tickHooks.get(phase);
    if (hooks) this.run(hooks, info);
  }

  promptOverride(s: SimState): string | null {
    return firstText(this.prompts, s);
  }

  promptNote(s: SimState): string | null {
    return firstText(this.notes, s);
  }

  pisteName(s: SimState): PisteData | null {
    for (const p of this.pistes) {
      const t = p.fn(s);
      if (t) return t;
    }
    return null;
  }

  worldLive(): boolean {
    for (let i = 0; i < this.live.length; i++) if (this.live[i]()) return true;
    return false;
  }

  dispose(): void {
    for (let i = this.disposers.length - 1; i >= 0; i--) this.disposers[i]();
    this.disposers.length = 0;
  }

  private settled = (id: string): boolean => this.handles.has(id) || this.mounted.has(id) || this.byId.get(id)?.enabled === false;

  private stand(place: number): void {
    this.at = place;
    setPlace(place);
  }

  private publish(name: string, value: unknown): void {
    this.handles.set(name, value);
    this.settledAt.set(name, this.at);
    this.log.push(`=${name}`);
  }

  private mount(f: Feature, place: number): void {
    if (!f.mount) return;
    this.stand(place);
    const value = f.mount(this.contextFor(f.id));
    this.mounted.add(f.id);
    this.settledAt.set(f.id, place);
    this.log.push(f.id);
    if (value !== undefined) this.handles.set(f.id, value);
  }

  private mountReady(): void {
    if (this.mounting) return;
    this.mounting = true;
    try {
      for (let f = nextReady(this.features, this.mounted, this.settled); f; f = nextReady(this.features, this.mounted, this.settled)) {
        if (!f.enabled || !f.mount) {
          this.mounted.add(f.id);
          continue;
        }
        this.openings.push({ place: ++this.places, file: f.file });
        this.mount(f, this.places);
      }
    } finally {
      this.mounting = false;
      this.openings.push({ place: ++this.places, file: null });
      this.stand(this.places);
    }
  }

  /** The first of `features` that would have mounted at `opening`, had it been there at the start. */
  private readyAt(features: readonly Feature[], opening: Opening): Feature | null {
    const settledBy = (id: string): boolean => this.byId.get(id)?.enabled === false || (this.settledAt.get(id) ?? Infinity) < opening.place;
    for (const f of features) {
      if (this.mounted.has(f.id)) continue;
      if (!f.enabled || !f.mount) {
        this.mounted.add(f.id);
        continue;
      }
      if (!opening.last) {
        if (f.file === undefined || opening.file === undefined) continue;
        if (opening.file !== null && fileOrder(f.file, opening.file) >= 0) continue;
      }
      if (f.after.every(settledBy)) return f;
    }
    return null;
  }

  private run<A>(hooks: Hook<A>[], a: A): void {
    for (let i = 0; i < hooks.length; i++) {
      const h = hooks[i];
      try {
        h.fn(a);
      } catch (e) {
        console.error(`[feature ${h.id}] hook failed and was turned off`, e);
        hooks.splice(i--, 1);
      }
    }
  }

  private addHook<P, A>(map: Map<P, Hook<A>[]>, phase: P, hook: Hook<A>): void {
    for (const a of hook.after) if (!this.byId.has(a)) throw new Error(`feature "${hook.id}": hook after unknown feature "${a}"`);
    const asRegistered = [...(map.get(phase) ?? []), hook].sort((a, b) => a.place - b.place || a.turn - b.turn);
    map.set(phase, topoOrder(asRegistered));
  }

  private contextFor(id: string): AppContext {
    const opt = (o?: FrameHookOptions) => o?.after ?? [];
    return {
      ...this.core,
      get: (name) => this.get(name),
      maybe: (name) => this.maybe(name),
      provide: (name, value) => {
        if (this.handles.has(name)) throw new Error(`"${name}" is published twice`);
        this.publish(name, value);
        this.mountReady();
      },
      onFrame: (phase, fn, o) => this.addHook(this.frameHooks, phase, { id, after: opt(o), place: this.at, turn: this.hookTurn++, fn }),
      onTick: (phase, fn, o) => this.addHook(this.tickHooks, phase, { id, after: opt(o), place: this.at, turn: this.hookTurn++, fn }),
      onPromptOverride: (fn) => insertByPlace(this.prompts, { place: this.at, fn }),
      onPromptNote: (fn) => insertByPlace(this.notes, { place: this.at, fn }),
      onPisteName: (fn) => insertByPlace(this.pistes, { place: this.at, fn }),
      onWorldLive: (fn) => void this.live.push(fn),
      debug: (name, value) => this.publishProp(name, value),
      debugGlobal: (name, value) => this.publishGlobal(name, value),
      onDispose: (fn) => void this.disposers.push(fn),
    };
  }
}
