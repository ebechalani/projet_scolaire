import { logoAction, saveSettingsAction } from "@/app/actions/settings";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Field } from "@/components/ui";
import { TIMEZONES } from "@/domain/referentiel";
import { requireAdmin } from "@/server/admin";
import { asActor } from "@/server/actor";
import { getSchoolSettings } from "@/server/services/referentials";

export default async function SchoolSettingsPage() {
  const actor = await requireAdmin();
  const s = await asActor(actor, (db) => getSchoolSettings(db, actor));
  const zones = (TIMEZONES as readonly string[]).includes(s.timezone) ? TIMEZONES : [s.timezone, ...TIMEZONES];
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="lg:col-span-2">
        <Card title="Identité et réglages">
          <ActionForm action={saveSettingsAction} className="space-y-4">
            <Field label="Nom de l'établissement" htmlFor="name" required>
              <input id="name" name="name" className="input" defaultValue={s.name} required maxLength={200} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Fuseau horaire" htmlFor="timezone">
                <select id="timezone" name="timezone" className="input" defaultValue={s.timezone}>
                  {zones.map((tz) => (
                    <option key={tz}>{tz}</option>
                  ))}
                </select>
              </Field>
              <Field label="Couleur principale" htmlFor="brandColor" hint="Utilisée pour les boutons et les en-têtes. Choisissez une teinte assez foncée pour rester lisible.">
                <input id="brandColor" name="brandColor" type="color" className="h-10 w-20 rounded border border-slate-300" defaultValue={s.brandColor} />
              </Field>
              <Field label="Délai avant relance (jours)" htmlFor="reminderDelayDays" hint="Délai minimal avant que l'équipe d'un projet puisse relancer le responsable d'une étape.">
                <input id="reminderDelayDays" name="reminderDelayDays" type="number" min={0} max={60} className="input" defaultValue={s.reminderDelayDays} />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Adresse e-mail de contact" htmlFor="contactEmail">
                <input id="contactEmail" name="contactEmail" type="email" className="input" defaultValue={s.contactEmail} />
              </Field>
              <Field label="Téléphone" htmlFor="contactPhone">
                <input id="contactPhone" name="contactPhone" className="input" defaultValue={s.contactPhone} />
              </Field>
            </div>
            <Field label="Adresse postale" htmlFor="address" hint="Reprise dans l'en-tête des documents imprimés.">
              <textarea id="address" name="address" rows={2} className="input" defaultValue={s.address} />
            </Field>
            <SubmitButton>Enregistrer</SubmitButton>
          </ActionForm>
        </Card>
      </div>
      <Card title="Logo">
        {s.hasLogo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/logo?v=${s.logoVersion}`} alt={`Logo de ${s.name}`} className="mb-3 max-h-24 w-auto" />
        ) : (
          <p className="mb-3 text-sm text-slate-600">Aucun logo pour le moment.</p>
        )}
        <ActionForm action={logoAction} className="space-y-3">
          <Field label="Fichier image" htmlFor="logo" hint="PNG, JPEG ou WebP, 300 Ko au maximum. Le logo n'est visible que des membres connectés de l'établissement.">
            <input id="logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp" className="block w-full text-sm" />
          </Field>
          <SubmitButton>Enregistrer le logo</SubmitButton>
        </ActionForm>
        {s.hasLogo ? (
          <ActionForm action={logoAction} className="mt-3">
            <input type="hidden" name="remove" value="1" />
            <SubmitButton className="btn-danger">Retirer le logo</SubmitButton>
          </ActionForm>
        ) : null}
      </Card>
      <HeaderLogoCard
        title="Second logo de l'en-tête des documents"
        slot="partenaire"
        present={s.hasPartnerLogo}
        version={s.logoVersion}
        ordinal="second"
        intro="Facultatif. Il se place à droite de l'en-tête des fiches et des documents imprimés ou exportés (réseau, partenaire, homologation)."
      />
      <HeaderLogoCard
        title="Troisième logo de l'en-tête des documents"
        slot="troisieme"
        present={s.hasThirdLogo}
        version={s.logoVersion}
        ordinal="troisième"
        intro="Facultatif. Avec les deux autres logos, il se place au centre de l'en-tête et le nom de l'établissement passe en dessous ; sans second logo, il prend la place de droite."
      />
    </div>
  );
}

/** Carte d'un logo d'en-tête facultatif : aperçu, dépôt, retrait. */
function HeaderLogoCard({
  title,
  slot,
  present,
  version,
  ordinal,
  intro,
}: {
  title: string;
  slot: "partenaire" | "troisieme";
  present: boolean;
  version: number;
  ordinal: string;
  intro: string;
}) {
  return (
    <Card title={title}>
      <p className="mb-3 text-sm text-slate-700">{intro}</p>
      {present ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/logo?emplacement=${slot}&v=${version}`} alt={`${ordinal === "second" ? "Second" : "Troisième"} logo de l'en-tête`} className="mb-3 max-h-24 w-auto" />
      ) : (
        <p className="mb-3 text-sm text-slate-600">Aucun {ordinal} logo pour le moment.</p>
      )}
      <ActionForm action={logoAction} className="space-y-3">
        <input type="hidden" name="slot" value={slot} />
        <Field
          label="Fichier image"
          htmlFor={`logo-${slot}`}
          hint="PNG ou JPEG de préférence (une image WebP s'affiche à l'écran mais n'est pas reprise dans les exports Word et PDF), 300 Ko au maximum."
        >
          <input id={`logo-${slot}`} name="logo" type="file" accept="image/png,image/jpeg,image/webp" className="block w-full text-sm" />
        </Field>
        <SubmitButton>Enregistrer le {ordinal} logo</SubmitButton>
      </ActionForm>
      {present ? (
        <ActionForm action={logoAction} className="mt-3">
          <input type="hidden" name="slot" value={slot} />
          <input type="hidden" name="remove" value="1" />
          <SubmitButton className="btn-danger">Retirer le {ordinal} logo</SubmitButton>
        </ActionForm>
      ) : null}
    </Card>
  );
}
