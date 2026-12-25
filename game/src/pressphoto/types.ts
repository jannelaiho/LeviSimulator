export interface Shot {
  /** what is in it: a key of SUBJECTS, or `event:<kind of happening>` */
  key: string;
  title: string;
  pay: number;
}

export interface PressState {
  /** the pictures not sold yet, one of each subject */
  roll: Shot[];
  /** the game minute each subject was last sold */
  sold: Record<string, number>;
  sales: number;
}
