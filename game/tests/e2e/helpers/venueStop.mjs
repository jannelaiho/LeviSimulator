/** Goes back outdoors from whatever room the player is in. False when the door never let them out. `waitFor` is `until`, or `untilSeeded` in a seeded run. */
export async function leaveVenue(page, waitFor) {
  if (!(await page.evaluate(() => !!window.__levi.state.interior))) return true;
  await page.evaluate(() => window.__levi.commands.push({ type: "leave" }));
  return waitFor(page, () => !window.__levi.state.interior, null, 10000);
}

/** Into the venue of `<id>[:<point>]`. True, or the reason why not. */
export async function enterVenue(page, where) {
  const [id, point = ""] = where.split(":");
  let result;
  // the game gives up on a door after 450 ms, which one slow software-WebGL frame can use up, so a shut door gets a second try
  for (let i = 0; i < 2; i++) {
    result = await page.evaluate(([id, point]) => (window.__seed?.during ?? ((p) => p))(window.__levi.setup.interior(id, point)), [id, point]);
    if (result === true || !/door would not open/.test(result)) break;
  }
  return result;
}

/** Until then a picture or a measurement would get the black fade of a door instead of the place. */
export async function doorFadeOver(page, waitFor) {
  if (!(await waitFor(page, () => !window.__levi.interiors.busy, null, 10000))) throw new Error("a door's black fade never ended");
}
