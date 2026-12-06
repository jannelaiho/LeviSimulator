/**
 * Mounts features once what they wait for is published, and runs their hooks for main.ts. Features and the
 * systems main.ts still builds itself coexist: main.ts publishes a system as soon as it exists, and every
 * feature that was waiting for it mounts right there. Startup fails loudly on a cycle or a missing name; a
 * hook that throws while playing is logged once and dropped, so one broken feature cannot stop the loop.
 */
import type { PisteData } from "../types";
import type { SimState } from "../sim";
import type { AppContext, Feature, FrameHookOptions, FrameInfo, FramePhase, Handles, TickInfo, TickPhase } from "./context";
import { diagnose, nextReady, topoOrder } from "./resolve";

/** The shared services main.ts builds before any feature mounts. */
export type CoreServices = Omit<
  AppContext,
  "get" | "maybe" | "provide" | "onFrame" | "onTick" | "onPromptOverride" | "onPisteName" | "debug" | "debugGlobal" | "onDispose"
>;

interface Hook<A> {
  id: string;
  after: readonly string[];
  fn: (a: A) => void;
}

export class FeatureHost {
  private readonly features: readonly Feature[];
  private readonly byId = new Map<string, Feature>();
  private readonly handles = new Map<string, unknown>();
  private readonly mounted = new Set<string>();
  private readonly frameHooks = new Map<FramePhase, Hook<FrameInfo>[]>();
  private readonly tickHooks = new Map<TickPhase, Hook<TickInfo>[]>();
  private readonly prompts: ((s: SimState) => string | null)[] = [];
  private readonly pistes: ((s: SimState) => PisteData | null)[] = [];
  private readonly debugProps: [string, unknown][] = [];
  private readonly debugGlobals: [string, unknown][] = [];
  private readonly disposers: (() => void)[] = [];
  private mounting = false;
  /** mount order, with "=name" where a system was published in between (window.__leviFeatures) */
  readonly log: string[] = [];

  constructor(
    features: readonly Feature[],
    private readonly core: CoreServices,
  ) {
    for (const f of features) {
      if (this.byId.has(f.id)) throw new Error(`feature "${f.id}" is defined twice`);
      this.byId.set(f.id, f);
    }
    this.features = features;
  }

  /** Mount the features that wait for nothing. */
  start(): void {
    this.mountReady();
  }

  /** Publish a system main.ts built; features waiting for it mount now. */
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

  /** For code still in main.ts that needs these features mounted first: throws if one is not. */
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

  /** End of startup: every enabled feature must have mounted. Publishes the debug handles. */
  finish(levi: Record<string, unknown> | null): void {
    const stuck = this.features.filter((f) => f.enabled && !this.mounted.has(f.id));
    if (stuck.length) {
      const known = new Set<string>([...this.handles.keys(), ...this.byId.keys()]);
      throw new Error(`features could not mount: ${diagnose(stuck, known)}`);
    }
    if (!this.core.debugOn) return;
    const w = window as unknown as Record<string, unknown>;
    for (const [k, v] of this.debugGlobals) w[k] = v;
    if (levi) for (const [k, v] of this.debugProps) levi[k] = v;
    w.__leviFeatures = this.log;
  }

  frame(phase: FramePhase, info: FrameInfo): void {
    const hooks = this.frameHooks.get(phase);
    if (hooks) this.run(hooks, info);
  }

  tick(phase: TickPhase, info: TickInfo): void {
    const hooks = this.tickHooks.get(phase);
    if (hooks) this.run(hooks, info);
  }

  /** The first prompt override that answers, or null. */
  promptOverride(s: SimState): string | null {
    for (const p of this.prompts) {
      const t = p(s);
      if (t !== null) return t;
    }
    return null;
  }

  pisteName(s: SimState): PisteData | null {
    for (const p of this.pistes) {
      const t = p(s);
      if (t) return t;
    }
    return null;
  }

  /** Undo what the features set up, newest first. The game itself never tears down; tests may. */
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
    const host = this;
    const opt = (o?: FrameHookOptions) => o?.after ?? [];
    return {
      ...this.core,
      get: (name) => host.get(name),
      maybe: (name) => host.maybe(name),
      provide: (name, value) => {
        if (host.handles.has(name)) throw new Error(`"${name}" is published twice`);
        host.handles.set(name, value);
        host.log.push(`=${name}`);
        host.mountReady();
      },
      onFrame: (phase, fn, o) => host.addHook(host.frameHooks, phase, { id, after: opt(o), fn }),
      onTick: (phase, fn, o) => host.addHook(host.tickHooks, phase, { id, after: opt(o), fn }),
      onPromptOverride: (fn) => void host.prompts.push(fn),
      onPisteName: (fn) => void host.pistes.push(fn),
      debug: (name, value) => void host.debugProps.push([name, value]),
      debugGlobal: (name, value) => void host.debugGlobals.push([name, value]),
      onDispose: (fn) => void host.disposers.push(fn),
    };
  }
}
