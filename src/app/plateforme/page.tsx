import Link from "next/link";
import { schoolStatusAction } from "@/app/actions/platform";
import { PublicShell } from "@/components/public-shell";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { formatInstant } from "@/domain/dates";
import { getSession, requirePlatformAdmin } from "@/server/auth/session";
import { listRequests, listSchools, REQUEST_STATUS_LABELS } from "@/server/services/schools";

export const metadata = { title: "Plateforme" };

export default async function PlatformPage() {
  const identity = await requirePlatformAdmin();
  const session = await getSession();
  const [requests, schools] = [await listRequests(identity), await listSchools(identity)];

  return (
    <PublicShell session={session} wide>
      <PageHeader
        title="Administration de la plateforme"
        subtitle="Demandes d'inscription et établissements. Le contenu des dossiers des écoles n'est pas accessible depuis cet espace."
      />
      <div className="space-y-6">
        <Card title="Demandes d'inscription">
          {requests.length === 0 ? (
            <Empty>Aucune demande pour le moment.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Établissement</th>
                    <th className="py-2 pr-4">Demandeur</th>
                    <th className="py-2 pr-4">Mise à jour</th>
                    <th className="py-2 pr-4">Statut</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {requests.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-4 font-medium text-slate-900">{r.schoolName}</td>
                      <td className="py-2 pr-4">
                        {r.requesterName}
                        <br />
                        <span className="text-xs text-slate-600">{r.requesterEmail}</span>
                      </td>
                      <td className="py-2 pr-4">{formatInstant(r.updatedAt, "Asia/Beirut")}</td>
                      <td className="py-2 pr-4">
                        <Badge tone={r.status === "approuvee" ? "success" : r.status === "refusee" ? "danger" : r.status === "complement_demande" ? "warning" : "info"}>
                          {REQUEST_STATUS_LABELS[r.status]}
                        </Badge>
                      </td>
                      <td className="py-2 text-right">
                        <Link href={`/plateforme/demandes/${r.id}`} className="btn-secondary">
                          Examiner
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Établissements">
          {schools.length === 0 ? (
            <Empty>Aucun établissement approuvé.</Empty>
          ) : (
            <ul className="divide-y divide-slate-200">
              {schools.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="font-semibold text-slate-900">{s.name}</p>
                    <p className="text-xs text-slate-600">
                      {s.contactEmail ?? "—"} · {s.timezone} · organisation Microsoft {s.msTenantId}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge tone={s.status === "active" ? "success" : "danger"} symbol={s.status === "active" ? "✓" : "⊘"}>
                      {s.status === "active" ? "Active" : "Suspendue"}
                    </Badge>
                    <form action={schoolStatusAction}>
                      <input type="hidden" name="schoolId" value={s.id} />
                      <input type="hidden" name="status" value={s.status === "active" ? "suspendue" : "active"} />
                      <button type="submit" className={s.status === "active" ? "btn-danger" : "btn-secondary"}>
                        {s.status === "active" ? "Suspendre" : "Réactiver"}
                      </button>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </PublicShell>
  );
}
