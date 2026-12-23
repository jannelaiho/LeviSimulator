// Runs in the page. Playwright sends it as source, so it may use nothing from this module's scope.
/**
 * Compares two pictures (data URLs) of one size. `changed` is the share of pixels, in percent, where a colour channel moved by more
 * than `step`, and `little` where it moved by less; `marked` is a data URL of the second picture in pale grey, with those in magenta and in amber.
 */
export async function comparePictures({ before, after, step = 12 }) {
  const load = async (url) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const g = canvas.getContext("2d", { willReadFrequently: true });
    g.drawImage(image, 0, 0);
    return { canvas, g, data: g.getImageData(0, 0, canvas.width, canvas.height) };
  };
  const [a, b] = [await load(before), await load(after)];
  if (a.canvas.width !== b.canvas.width || a.canvas.height !== b.canvas.height) throw new Error("the two pictures differ in size");
  const [p, q] = [a.data.data, b.data.data];
  const MARK = [null, [250, 190, 70], [230, 0, 160]];
  const count = [0, 0, 0];
  for (let i = 0; i < q.length; i += 4) {
    const far = Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2]));
    const kind = far > step ? 2 : far > 0 ? 1 : 0;
    count[kind]++;
    const grey = 170 + (q[i] + q[i + 1] + q[i + 2]) / 9;
    for (let c = 0; c < 3; c++) q[i + c] = MARK[kind]?.[c] ?? grey;
  }
  b.g.putImageData(b.data, 0, 0);
  const share = (n) => (n * 400) / q.length;
  return { changed: share(count[2]), little: share(count[1]), marked: b.canvas.toDataURL("image/png") };
}

/** What the numbers of `comparePictures` say in words. */
export function inWords({ changed, little }) {
  const share = (n) => (n < 0.1 ? "under 0.1" : n.toFixed(1));
  if (changed === 0 && little === 0) return "the same";
  if (changed === 0) return `${share(little)} % of the picture changed a little`;
  return `${share(changed)} % of the picture changed${little >= 5 ? `, and ${share(little)} % a little` : ""}`;
}
