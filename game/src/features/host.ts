import type { PisteData } from "../types";
import type { SimState } from "../sim";
import type { AppContext, Feature, FrameHookOptions, FrameInfo, FramePhase, Handles, TickInfo, TickPhase } from "./context";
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

interface Hook<A> {
  id: string;
  after: readonly string[];
  fn: (a: A) => void;
}

const firstText = (from: readonly ((s: SimState) => string | null)[], s: SimState): string | null => {
  for (const f of from) {
    const t = f(s);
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
  private readonly prompts: ((s: SimState) => string | null)[] = [];
  private readonly notes: ((s: SimState) => string | null)[] = [];
  private readonly pistes: ((s: SimState) => PisteData | null)[] = [];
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

  /** Mounts features whose code came after `finish()`: behind all others, so theirs are the last hooks and actions of equal rank. */
  add(features: readonly Feature[]): void {
    this.enlist(features);
    this.mountReady();
    this.checkMounted();
  }

  provide<K extends keyof Handles>(name: K, value: Handles[K]): void {
    if (this.handles.has(name)) throw new Error(`"${name}" is published twice`);
    if (this.byId.has(name)) throw new Error(`"${name}" is a feature id: the feature publishes it`);
    this.handles.set(name, value);
    this.log.push(`=${name}`);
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
      const t = p(s);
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

  private mountReady(): void {
    if (this.mounting) return;
    this.mounting = true;
    try {
      for (let f = nextReady(this.features, this.mounted, this.settled); f; f = nextReady(this.features, this.mounted, this.settled)) {
        if (!f.enabled || !f.mount) {
          this.mounted.add(f.id);
          continue;
        }
        const value = f.mount(this.contextFor(f.id));
        this.mounted.add(f.id);
        this.log.push(f.id);
        if (value !== undefined) this.handles.set(f.id, value);
      }
    } finally {
      this.mounting = false;
    }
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
    const list = [...(map.get(phase) ?? []), hook];
    map.set(phase, topoOrder(list));
  }

  private contextFor(id: string): AppContext {
    const opt = (o?: FrameHookOptions) => o?.after ?? [];
    return {
      ...this.core,
      get: (name) => this.get(name),
      maybe: (name) => this.maybe(name),
      provide: (name, value) => {
        if (this.handles.has(name)) throw new Error(`"${name}" is published twice`);
        this.handles.set(name, value);
        this.log.push(`=${name}`);
        this.mountReady();
      },
      onFrame: (phase, fn, o) => this.addHook(this.frameHooks, phase, { id, after: opt(o), fn }),
      onTick: (phase, fn, o) => this.addHook(this.tickHooks, phase, { id, after: opt(o), fn }),
      onPromptOverride: (fn) => void this.prompts.push(fn),
      onPromptNote: (fn) => void this.notes.push(fn),
      onPisteName: (fn) => void this.pistes.push(fn),
      onWorldLive: (fn) => void this.live.push(fn),
      debug: (name, value) => this.publishProp(name, value),
      debugGlobal: (name, value) => this.publishGlobal(name, value),
      onDispose: (fn) => void this.disposers.push(fn),
    };
  }
}
