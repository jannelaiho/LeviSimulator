export interface RepState {
  venues: Record<string, RepMark>;
  police?: RepMark;
  // saves from before this field existed have their arrests turned into marks
  adopted?: boolean;
}

export interface RepMark {
  n: number;
  t: number;
}
