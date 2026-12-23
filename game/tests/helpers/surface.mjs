/** Metres from a point to the nearest triangle of the geometries. */
export function toSurface(THREE, geos, point) {
  const tri = new THREE.Triangle();
  const on = new THREE.Vector3();
  let best = Infinity;
  for (const geo of geos) {
    const at = geo.getAttribute("position");
    const n = geo.index ? geo.index.count : at.count;
    const v = (i) => (geo.index ? geo.index.getX(i) : i);
    for (let i = 0; i < n; i += 3) {
      tri.setFromAttributeAndIndices(at, v(i), v(i + 1), v(i + 2));
      best = Math.min(best, tri.closestPointToPoint(point, on).distanceTo(point));
    }
  }
  return best;
}
