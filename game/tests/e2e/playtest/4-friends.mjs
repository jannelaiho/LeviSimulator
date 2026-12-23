/** Two players invite each other: one says no, one says yes, and both hear about it. */
export default async ({ A, B, lib }) => {
  const { play, sleep } = lib;
  const [a, b] = [await lib.thumbs(A), await lib.thumbs(B)];
  await play.goNear(A, { x: -1345, z: -1665 });
  await play.goNear(B, { x: -1345, z: -1690 });
  const id = (page) => page.evaluate(() => window.__leviNet.selfId);
  const invite = (page, to, what, label) =>
    page.evaluate(
      ([what, to, label]) => {
        const { x, z } = window.__levi.state.player;
        return window.__levi.social.offer(what, x, z, "", { label, to });
      },
      [what, to, label],
    );
  const round = async (from, to, hands, answer, what, label) => {
    await play.toasts(from);
    await play.toasts(to);
    const sent = await invite(from, await id(to), what, label);
    await sleep(1500);
    const card = await lib.shot(to, `friends-${what}`, 60000);
    const button = await hands.tap("[data-code]", `^${answer}$`);
    await sleep(2000);
    return {
      sent,
      card,
      button: `${button.w}x${button.h}`,
      inviterReads: await play.toasts(from),
      friendReads: await play.toasts(to),
      after: await lib.shot(to, `friends-${what}-after`, 60000),
    };
  };
  return {
    no: await round(A, B, b, "No", "race", "a race to the lift"),
    yes: await round(B, A, a, "Join", "darts", "darts"),
  };
};
