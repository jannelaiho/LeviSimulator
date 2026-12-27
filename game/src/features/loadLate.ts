import type { Feature } from "./context";
import type { FeatureHost } from "./host";

type Ask = () => Promise<{ LATE_FEATURES: readonly Feature[] }>;

/** The features that no trip starts without, but that the title screen does. */
export class LateFeatures {
  here = false;
  /** The code arrived and did not start: no download can mend that. */
  broken = false;
  private load: Promise<void> | null = null;

  constructor(
    private readonly host: Pick<FeatureHost, "add">,
    private readonly ask: Ask = () => import("./late"),
  ) {}

  /** A failed download is asked for again by the next call; one that arrived but did not start stays failed, as half of it may run. */
  ready(): Promise<void> {
    this.load ??= this.ask().then(
      ({ LATE_FEATURES }) => {
        try {
          this.host.add(LATE_FEATURES);
        } catch (e) {
          this.broken = true;
          console.error("[late] features did not start", e);
          throw e;
        }
        this.here = true;
      },
      (e) => {
        this.load = null;
        throw e;
      },
    );
    return this.load;
  }

  /** Asks ahead of the trip, and only a few times: a tab left open at the title after a release would ask for ever. */
  warm(tries = 3, waitMs = 10_000): void {
    this.ready().catch((e) => {
      if (this.broken) return;
      if (tries > 1) setTimeout(() => this.warm(tries - 1, waitMs), waitMs);
      else console.warn("[late] features not here yet", e);
    });
  }
}
