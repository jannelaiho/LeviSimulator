import assert from "node:assert/strict";
import { checkScenes, readPictures } from "./e2e/look-pictures.mjs";

const test = (name, f) => {
  f();
  console.log(`PASS ${name}`);
};

test("no --shot is one stop without a picture", () => assert.deepEqual(readPictures([["do", "a"]]), [{ do: ["a"] }]));
test("the order does not matter with one --shot", () =>
  assert.deepEqual(
    readPictures([
      ["do", "a"],
      ["shot", "x"],
      ["time", "12:00"],
      ["do", "b"],
    ]),
    [{ do: ["a", "b"], time: "12:00", shot: "x" }],
  ));
test("each --shot takes the steps before it, and time, weather and camera hold", () =>
  assert.deepEqual(
    readPictures([
      ["cam", "1"],
      ["time", "12:00"],
      ["do", "a"],
      ["shot", "noon"],
      ["time", "22:00"],
      ["shot", "night"],
      ["weather", "snow"],
      ["do", "b"],
      ["shot", "storm"],
    ]),
    [
      { do: ["a"], cam: "1", time: "12:00", shot: "noon" },
      { do: [], cam: "1", time: "22:00", shot: "night" },
      { do: ["b"], cam: "1", time: "22:00", weather: "snow", shot: "storm" },
    ],
  ));
test("a step after the last of several pictures is refused", () =>
  assert.throws(
    () =>
      readPictures([
        ["shot", "a"],
        ["shot", "b"],
        ["do", "c"],
      ]),
    /--do after the last --shot/,
  ));
test("two pictures with one name are refused", () =>
  assert.throws(
    () =>
      readPictures([
        ["shot", "a"],
        ["shot", "a"],
      ]),
    /two pictures/,
  ));

const plainThenStorm = [{ do: [] }, { do: [], weather: "snow" }];
test("weather that only a later picture sets is refused with several stops, where it would reach the next one", () =>
  assert.throws(() => checkScenes(plainThenStorm, 2), /--weather before the first --shot/));
test("the same pictures are fine at one stop, or when the first one sets the weather too", () => {
  checkScenes(plainThenStorm, 1);
  checkScenes([{ do: [], weather: "clear" }, plainThenStorm[1]], 2);
});
