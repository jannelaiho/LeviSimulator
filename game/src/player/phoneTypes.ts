import type { Command, SimState } from "../sim";
import type { World } from "../types";
import type { Net } from "../net";
import type { EventSystem } from "../events";
import type { InteriorSystem } from "../interiors";
import type { CameraRig } from "./cameraRig";
import type { Controls } from "./controls";
import type { Wheels } from "./wheels";

export interface PhoneOptions {
  hudRoot: HTMLElement;
  controls: Controls;
  rig: CameraRig;
  world: World;
  net: Net;
  events: EventSystem;
  interiors: InteriorSystem;
  wheels: () => Wheels;
  commands: Command[];
  getState: () => SimState;
  toggleMap: (on: boolean) => void;
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
}

export interface PhoneHost {
  readonly o: PhoneOptions;
  readonly screen: HTMLElement;
  showing(app: "taxi" | "friends" | "selfie"): boolean;
  show(app: "home" | "feed" | "taxi"): void;
  frame(title: string, foot?: string): HTMLDivElement;
}
