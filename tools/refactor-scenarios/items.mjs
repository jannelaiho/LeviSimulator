const styles = [
  "apres",
  "bar",
  "pub",
  "karaoke",
  "club",
  "arena",
  "lappish",
  "restaurant",
  "seafood",
  "asian",
  "fastfood",
  "cafe",
  "kiosk",
  "hotel",
  "shop",
  "sauna",
  "rental",
  "booth",
  "club:neon",
  "club:disco",
  "club:techno",
  "club:schlager",
  "nonsense",
];

export default (M, seed) => {
  const log = [];
  for (const st of styles) for (let h = 0; h < 24; h += 1 + (seed % 3)) log.push(`t,${st},${h},${JSON.stringify(M.styleMenu(st, h))}`);
  log.push(`t,${JSON.stringify(styles.map((st) => M.styleMenu(st)))}`);
  return log;
};
