const MOVING = /^(ski|drive)(?::(.+))?$/;
const STANDING = /^(square|front|summit|-?[\d.]+\/-?[\d.]+)(,-?[\d.]+){0,3}$/;
const VENUE = /^\w+(:\w+)?(,-?[\d.]+){0,3}$/;

/** The stops of render-bench.mjs's arguments, in the order given: `--at` and `--venue` each take several with ";", and may be repeated. */
export function readStops(args) {
  const stops = [];
  args.forEach((arg, i) => {
    if (arg !== "--at" && arg !== "--venue") return;
    const venue = arg === "--venue";
    const value = args[i + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`${arg} needs a stop`);
    for (const where of value.split(";").map((s) => s.trim())) stops.push(readStop(where, venue));
  });
  return named(stops.length ? stops : [readStop("square", false), readStop("front", false)]);
}

// two stops at one place must not overwrite each other's picture
function named(stops) {
  const files = stops.map((s) => s.where.replace(/\W/g, "_"));
  return stops.map((s, i) => ({ ...s, file: files.indexOf(files[i]) === files.lastIndexOf(files[i]) ? files[i] : `${files[i]}-${i + 1}` }));
}

function readStop(text, venue) {
  if (venue && !VENUE.test(text)) throw new Error(`--venue does not know "${text}": <id>[:<point>][,yaw,dist,pitch], e.g. v39 or v12:bar`);
  const [, moving, id] = (!venue && MOVING.exec(text)) || [];
  if (moving) return { where: text, moving, id };
  if (!venue && !STANDING.test(text)) throw new Error(`--at does not know "${text}": square, front, summit, x/z, ski or drive (a room is --venue <id>)`);
  const [where, yaw, dist, pitch] = text.split(",");
  return { where, venue, yaw, dist, pitch };
}

/** What is wrong with these stops together, or null. */
export function stopsFault(stops, { seeded, aurora }) {
  if (stops.slice(0, -1).some((s) => s.moving === "drive")) return "drive must be the last stop: the player stays in the car";
  if (seeded && stops.some((s) => s.moving)) return "--seed takes standing stops only: no two runs ski or drive the same line";
  if (aurora && stops.some((s) => s.moving)) return "--aurora takes standing stops only: a ride keeps its eyes on the way";
  if (aurora && stops.some((s) => s.venue)) return "--aurora takes outdoor stops only: no room shows the sky";
  return null;
}
