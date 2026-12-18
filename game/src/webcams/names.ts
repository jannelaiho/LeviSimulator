import webcams from "../../../places/levi/webcams.json" with { type: "json" };

export const CAM_NAMES: Readonly<Record<keyof typeof webcams.names, readonly [string, string]>> = webcams.names as Record<
  keyof typeof webcams.names,
  [string, string]
>;

export type CamId = keyof typeof CAM_NAMES;

export const isCamId = (v: string): v is CamId => Object.hasOwn(CAM_NAMES, v);

export const camPath = (id: string): string => `/cam/${id}`;

export const camFromPath = (path: string): CamId | null => {
  const m = /^\/cam\/([a-zA-Z]{1,16})\/?$/.exec(path);
  return m && isCamId(m[1]) ? m[1] : null;
};
