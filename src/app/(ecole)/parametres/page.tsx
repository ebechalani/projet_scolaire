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
          <img src="/api/logo" alt={`Logo de ${s.name}`} className="mb-3 max-h-24 w-auto" />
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
      <Card title="Second logo de l'en-tête des documents">
        <p className="mb-3 text-sm text-slate-700">
          Facultatif. Il se place à droite de l&apos;en-tête des fiches et des documents imprimés ou exportés (réseau, partenaire, homologation).
          Pour afficher plusieurs logos côte à côte, réunissez-les dans une seule image.
        </p>
        {s.hasPartnerLogo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src="/api/logo?emplacement=partenaire" alt="Second logo de l'en-tête" className="mb-3 max-h-24 w-auto" />
        ) : (
          <p className="mb-3 text-sm text-slate-600">Aucun second logo pour le moment.</p>
        )}
        <ActionForm action={logoAction} className="space-y-3">
          <input type="hidden" name="slot" value="partenaire" />
          <Field label="Fichier image" htmlFor="logo-partenaire" hint="PNG ou JPEG de préférence (une image WebP s'affiche à l'écran mais n'est pas reprise dans les exports Word et PDF), 300 Ko au maximum.">
            <input id="logo-partenaire" name="logo" type="file" accept="image/png,image/jpeg,image/webp" className="block w-full text-sm" />
          </Field>
          <SubmitButton>Enregistrer le second logo</SubmitButton>
        </ActionForm>
        {s.hasPartnerLogo ? (
          <ActionForm action={logoAction} className="mt-3">
            <input type="hidden" name="slot" value="partenaire" />
            <input type="hidden" name="remove" value="1" />
            <SubmitButton className="btn-danger">Retirer le second logo</SubmitButton>
          </ActionForm>
        ) : null}
      </Card>
    </div>
  );
}
