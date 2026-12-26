export interface EventsNet {
  selfId: number;
  readonly remotes: {
    readonly map: Map<number, { nick: string; cur: { x: number; z: number; interior: string; mode: string; vcol: number } | null }>;
    readonly list: readonly {
      readonly id: number;
      readonly visible: boolean;
      readonly muted: boolean;
      readonly velocityX: number;
      readonly velocityZ: number;
      cur: { x: number; z: number; yaw: number; vcol: number; interior: string; mode: string } | null;
    }[];
    clockKnown(): boolean;
    serverNow(): number;
  };
  readonly client: { readonly isOnline: boolean };
  readonly chat: { line(kind: "chat" | "sys" | "err", text: string, nick?: string, color?: string): void };
  sendPing?(x: number, z: number, label: string): boolean;
  onPing?: (id: number, nick: string, x: number, z: number, label: string) => void;
}
