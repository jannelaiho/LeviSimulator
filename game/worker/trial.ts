import { type RescueEnv, rescue, Saves as RescueSaves } from "./rescue";

export class Saves extends RescueSaves {
  break(how: string, ids: string[]): void {
    const sql = this.ctx.storage.sql;
    if (how === "wipe") sql.exec(`DELETE FROM saves`);
    for (const id of ids) {
      if (how === "lose") sql.exec(`DELETE FROM saves WHERE id = ?`, id);
      if (how === "touch") sql.exec(`UPDATE saves SET at = ? WHERE id = ?`, Date.now(), id);
      if (how === "damage") sql.exec(`UPDATE saves SET data = 'broken' WHERE id = ?`, id);
    }
  }
}

export async function trialRoute(req: Request, env: { SAVES: DurableObjectNamespace<Saves> }, url: URL): Promise<Response> {
  if (!url.hostname.startsWith("b-claude-project-thread-qgzly0-")) return new Response("Not found", { status: 404 });
  const how = url.searchParams.get("break");
  if (!how) return rescue(req, env as unknown as RescueEnv);
  await env.SAVES.get(env.SAVES.idFromName("global")).break(how, (await req.json()) as string[]);
  return Response.json("broken");
}
