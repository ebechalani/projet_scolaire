import { asActor } from "@/server/actor";
import { getSession } from "@/server/auth/session";
import { downloadError, downloadResponse } from "@/server/download";
import { parseProjectFilters, statisticsCsv } from "@/server/services/stats";
import { todayIn } from "@/domain/dates";

/** Détail des fiches accessibles à la personne, au format CSV (mêmes filtres qu'à l'écran). */
export async function GET(request: Request): Promise<Response> {
  const actor = (await getSession())?.actor;
  if (!actor) return new Response(null, { status: 404 });
  try {
    const filters = parseProjectFilters(new URL(request.url).searchParams);
    const csv = await asActor(actor, (db) => statisticsCsv(db, actor, filters));
    return downloadResponse({
      data: Buffer.from(csv, "utf-8"),
      fileName: `fiches-action-${todayIn(actor.school.timezone)}.csv`,
      mime: "text/csv; charset=utf-8",
    });
  } catch (error) {
    return downloadError(error);
  }
}
