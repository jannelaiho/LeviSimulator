// Runs in the page. Playwright sends it as source, so it may use nothing from this module's scope.
/**
 * Compares two pictures (data URLs) of one size. `changed` is the share of pixels, in percent, where a colour channel moved by more
 * than `step`; `marked` is a data URL of the second picture in pale grey with those pixels in magenta.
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
  let moved = 0;
  for (let i = 0; i < q.length; i += 4) {
    const far = Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])) > step;
    const grey = 170 + (q[i] + q[i + 1] + q[i + 2]) / 9;
    if (far) moved++;
    q[i] = far ? 230 : grey;
    q[i + 1] = far ? 0 : grey;
    q[i + 2] = far ? 160 : grey;
  }
  b.g.putImageData(b.data, 0, 0);
  return { changed: (moved * 400) / q.length, marked: b.canvas.toDataURL("image/png") };
}
