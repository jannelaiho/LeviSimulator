export const PING_HERE = "here";
export const pingPlace = (label: string): string => (label === PING_HERE ? label : `at ${label}`);
