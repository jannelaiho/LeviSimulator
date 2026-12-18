export interface DropsState {
  out: DropOut[];
  say: string;
  saySeq: number;
}

export type DropCommand = { a: "out"; what: DropWhat } | { a: "in"; thing: DropThing; back?: boolean };

export type DropWhat = string;

export interface DropOut extends DropThing {
  x: number;
  z: number;
  yaw: number;
  local?: boolean;
}

export interface DropThing {
  code: number;
  a: number;
  b: number;
}
