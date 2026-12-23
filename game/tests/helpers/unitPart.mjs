/** The share K/N of the files ("2/3"), so that N machines run each file exactly once. The files come in the same order on each of them. */
export function unitPart(files, part) {
  if (!part) return files;
  const [, k, n] = (part.match(/^([1-9]\d?)\/([1-9]\d?)$/) ?? []).map(Number);
  if (!(k <= n)) throw new Error(`UNIT_PART is "${part}"; it must be like 2/3`);
  return files.filter((_, i) => i % n === k - 1);
}
