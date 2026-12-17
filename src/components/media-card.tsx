import type { ReactNode } from "react";
import { Badge } from "@/components/ui";
import { formatInstant } from "@/domain/dates";
import { CHANNEL_LABELS, COMM_STATUS_LABELS, MEDIA_KIND_LABELS, RIGHTS_BASIS_LABELS, type Channel, type CommStatus, type RightsBasis } from "@/domain/referentiel";

export function fileSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo` : `${Math.max(1, Math.round(bytes / 1024))} Ko`;
}

export function CommStatusBadge({ status }: { status: CommStatus }) {
  const style = { a_preparer: { tone: "warning", symbol: "✎" }, pret: { tone: "info", symbol: "◔" }, publie: { tone: "success", symbol: "✓" } } as const;
  return (
    <Badge tone={style[status].tone} symbol={style[status].symbol}>
      {COMM_STATUS_LABELS[status]}
    </Badge>
  );
}

/** État de diffusion d'un média : « Privé » tant que les droits n'ont pas été déclarés. */
export function RightsBadge({ authorized }: { authorized: boolean }) {
  return authorized ? (
    <Badge tone="success" symbol="✓">
      Diffusion autorisée
    </Badge>
  ) : (
    <Badge tone="neutral" symbol="🔒">
      Privé
    </Badge>
  );
}

export type MediaCardData = {
  id: string;
  filename: string;
  kind: "photo" | "support";
  caption: string;
  isImage: boolean;
  sizeBytes?: number;
  authorized: boolean;
  channels: Channel[];
  basis: RightsBasis | null;
  rightsByName: string | null;
  rightsAt: Date | null;
};

/** Vignette d'un média avec l'état de ses droits de diffusion ; `children` reçoit les actions. */
export function MediaCard({ media, timezone, children }: { media: MediaCardData; timezone: string; children?: ReactNode }) {
  return (
    <li className="flex flex-col rounded-md border border-slate-200 bg-white p-3" id={`media-${media.id}`}>
      {media.isImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/medias/${media.id}?apercu=1`} alt={media.caption || `Photo : ${media.filename}`} loading="lazy" className="mb-2 h-40 w-full rounded bg-slate-100 object-contain" />
      ) : (
        <div aria-hidden="true" className="mb-2 flex h-40 w-full items-center justify-center rounded bg-slate-100 text-sm font-semibold uppercase text-slate-500">
          {media.filename.split(".").pop()}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <RightsBadge authorized={media.authorized} />
        <span className="text-xs text-slate-600">
          {MEDIA_KIND_LABELS[media.kind].split(" (")[0]}
          {media.sizeBytes ? ` · ${fileSize(media.sizeBytes)}` : ""}
        </span>
      </div>
      <a href={`/api/medias/${media.id}`} className="link mt-1 break-all text-sm" download>
        {media.filename}
      </a>
      {media.caption ? <p className="mt-1 text-sm text-slate-800">{media.caption}</p> : null}
      {media.authorized ? (
        <p className="mt-1 text-xs text-slate-600">
          Autorisé pour : {media.channels.map((c) => CHANNEL_LABELS[c]).join(", ")}.
          <br />
          {media.basis ? RIGHTS_BASIS_LABELS[media.basis] : ""}
          {media.rightsByName ? ` — déclaré par ${media.rightsByName}${media.rightsAt ? ` le ${formatInstant(media.rightsAt, timezone)}` : ""}` : ""}.
        </p>
      ) : null}
      {children}
    </li>
  );
}
