import Link from "next/link";
import { notFound } from "next/navigation";
import { CommStatusBadge } from "@/components/media-card";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { formatDateLong, todayIn } from "@/domain/dates";
import { CHANNEL_LABELS, COMM_STATUS_LABELS, COMM_STATUSES, type CommStatus } from "@/domain/referentiel";
import { asActor } from "@/server/actor";
import { requireActor } from "@/server/auth/session";
import { canViewCommunication, listEditorial, type EditorialItem } from "@/server/services/communication";

export const metadata = { title: "Communication" };

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

function monthTitle(key: string): string {
  if (key === "") return "Sans échéance";
  const [year, month] = key.split("-");
  return `${MONTHS[Number(month) - 1]} ${year}`;
}

function RequestLine({ item }: { item: EditorialItem }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 py-3">
      <div className="min-w-0">
        <Link href={`/communication/${item.id}`} prefetch={false} className="link">
          {item.title}
        </Link>
        <p className="text-xs text-slate-600">
          {item.project.title} · {item.project.organizerName}
          {item.project.period ? ` · ${item.project.period}` : ""}
        </p>
        <p className="text-xs text-slate-600">
          {item.channels.map((c) => CHANNEL_LABELS[c]).join(", ")} · {item.media.length} support{item.media.length > 1 ? "s" : ""} autorisé{item.media.length > 1 ? "s" : ""}
          {item.hiddenMedia > 0 ? ` · ${item.hiddenMedia} support${item.hiddenMedia > 1 ? "s" : ""} privé${item.hiddenMedia > 1 ? "s" : ""} (non visible${item.hiddenMedia > 1 ? "s" : ""})` : ""}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>{item.dueDate ? <span className="first-letter:uppercase">{formatDateLong(item.dueDate)}</span> : "Sans échéance"}</span>
        <CommStatusBadge status={item.status} />
        {item.late ? (
          <Badge tone="danger" symbol="!">
            Échéance dépassée
          </Badge>
        ) : null}
        {item.project.cancelled ? (
          <Badge tone="danger" symbol="⊘">
            Action {item.project.statusLabel.toLowerCase()}
          </Badge>
        ) : null}
      </div>
    </li>
  );
}

export default async function CommunicationPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor();
  if (!canViewCommunication(actor)) notFound();
  const params = await searchParams;
  const requested = typeof params.etat === "string" ? params.etat : "";
  const filter: CommStatus | "" = (COMM_STATUSES as readonly string[]).includes(requested) ? (requested as CommStatus) : "";
  const today = todayIn(actor.school.timezone);
  const { requests, needs } = await asActor(actor, (db) => listEditorial(db, actor, today));
  const count = (s: CommStatus) => requests.filter((r) => r.status === s).length;
  const shown = filter ? requests.filter((r) => r.status === filter) : requests;
  const late = requests.filter((r) => r.late).length;

  // Calendrier éditorial : les demandes regroupées par mois d'échéance.
  const byMonth = new Map<string, EditorialItem[]>();
  for (const item of shown) {
    const key = item.dueDate ? item.dueDate.slice(0, 7) : "";
    byMonth.set(key, [...(byMonth.get(key) ?? []), item]);
  }
  const months = [...byMonth.keys()].sort((a, b) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)));

  return (
    <>
      <PageHeader
        title="Calendrier éditorial"
        subtitle={`${count("a_preparer")} à préparer · ${count("pret")} prêt${count("pret") > 1 ? "s" : ""} · ${count("publie")} publié${count("publie") > 1 ? "s" : ""}${late > 0 ? ` · ${late} en retard` : ""}. Vous voyez les demandes des équipes et leurs supports autorisés, pas le reste des dossiers.`}
      />
      <nav aria-label="États des demandes" className="mb-4 flex flex-wrap gap-2">
        {(["", ...COMM_STATUSES] as const).map((s) => {
          const active = s === filter;
          return (
            <Link
              key={s || "toutes"}
              href={s ? `/communication?etat=${s}` : "/communication"}
              aria-current={active ? "page" : undefined}
              className={`rounded-full border px-3 py-1.5 text-sm font-medium ${active ? "border-brand bg-brand text-white" : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"}`}
            >
              {s ? COMM_STATUS_LABELS[s] : "Toutes"}
              <span className="ml-1.5 font-bold">{s ? count(s) : requests.length}</span>
            </Link>
          );
        })}
      </nav>

      {shown.length === 0 ? (
        <Empty>{requests.length === 0 ? "Aucune demande n'a encore été adressée au service communication." : "Aucune demande dans cet état."}</Empty>
      ) : (
        <div className="space-y-6">
          {months.map((key) => (
            <Card key={key || "sans"} title={<span className="inline-block first-letter:uppercase">{monthTitle(key)}</span>}>
              <ul className="divide-y divide-slate-200">
                {byMonth.get(key)!.map((item) => (
                  <RequestLine key={item.id} item={item} />
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}

      {needs.length > 0 ? (
        <div className="mt-6">
          <Card title="Besoins signalés dans des fiches validées, sans demande pour l'instant">
            <ul className="divide-y divide-slate-200">
              {needs.map((n) => (
                <li key={n.projectId} className="py-3 text-sm">
                  <p className="font-semibold text-slate-900">{n.project.title}</p>
                  <p className="text-xs text-slate-600">
                    {n.project.typeLabel}
                    {n.project.period ? ` · ${n.project.period}` : ""}
                    {n.project.classNames.length > 0 ? ` · ${n.project.classNames.join(", ")}` : ""} · {n.project.organizerName}
                  </p>
                  <p className="mt-1 whitespace-pre-line text-slate-800">{n.need}</p>
                </li>
              ))}
            </ul>
            <p className="hint mt-3">Ces actions n&apos;ont pas encore fait l&apos;objet d&apos;une demande : vous pouvez prendre contact avec l&apos;organisateur.</p>
          </Card>
        </div>
      ) : null}
    </>
  );
}
