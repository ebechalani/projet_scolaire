import { emailEnabledAction, retryEmailsAction } from "@/app/actions/emails";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Alert, Badge, Card, Empty } from "@/components/ui";
import { formatInstant } from "@/domain/dates";
import { requireAdmin } from "@/server/admin";
import { asActor } from "@/server/actor";
import { emailTransportStatus, getEmailActivity } from "@/server/services/emails";

export default async function EmailSettingsPage() {
  const actor = await requireAdmin();
  const activity = await asActor(actor, (db) => getEmailActivity(db, actor));
  const transport = emailTransportStatus();

  return (
    <div className="space-y-6">
      {!transport.configured ? (
        <Alert tone="warning" title="Aucun service d'envoi n'est configuré sur ce serveur">
          <p>
            Les notifications restent visibles dans l&apos;application, mais aucun e-mail ne part. La configuration (serveur SMTP, adresse
            d&apos;expédition) se fait dans les variables d&apos;environnement du serveur ; elle n&apos;est pas modifiable depuis cette page.
          </p>
        </Alert>
      ) : transport.simulated ? (
        <Alert tone="warning" title="Envoi simulé">
          <p>
            Environnement de test local : les e-mails sont écrits dans le journal du serveur et ne sont <strong>pas</strong> envoyés. Ce mode est
            impossible en production.
          </p>
        </Alert>
      ) : (
        <Alert tone="info" title="Service d'envoi configuré">
          <p>Les e-mails partent par {transport.name}.</p>
        </Alert>
      )}

      <Card
        title="Notifications par e-mail"
        actions={
          <Badge tone={activity.enabled ? "success" : "neutral"} symbol={activity.enabled ? "✓" : "○"}>
            {activity.enabled ? "Activées" : "Désactivées"}
          </Badge>
        }
      >
        <p className="text-sm text-slate-700">
          Lorsque l&apos;envoi est activé, chaque notification (dépôt, demande de compléments, décision, affectation, retard) est aussi adressée par
          e-mail à la personne concernée, une seule fois, avec un lien vers le dossier sécurisé. Le message ne contient ni pièce jointe ni détail du
          dossier, et chaque membre peut refuser ces e-mails depuis sa page « Notifications ».
        </p>
        <ActionForm action={emailEnabledAction} className="mt-3">
          <input type="hidden" name="enabled" value={activity.enabled ? "non" : "oui"} />
          <SubmitButton className={activity.enabled ? "btn-secondary" : "btn-primary"}>
            {activity.enabled ? "Désactiver l'envoi par e-mail" : "Activer l'envoi par e-mail"}
          </SubmitButton>
        </ActionForm>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Envoyés</dt>
            <dd className="text-lg font-bold text-slate-900">{activity.sent}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">En attente</dt>
            <dd className="text-lg font-bold text-slate-900">{activity.pending}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Échecs à traiter</dt>
            <dd className="text-lg font-bold text-slate-900">{activity.failures.length}</dd>
          </div>
        </dl>
      </Card>

      <Card
        title="Échecs d'envoi"
        actions={
          activity.failures.length > 0 ? (
            <ActionForm action={retryEmailsAction}>
              <SubmitButton className="btn-secondary">Réessayer les envois en échec</SubmitButton>
            </ActionForm>
          ) : null
        }
      >
        {activity.failures.length === 0 ? (
          <Empty>Aucun échec d&apos;envoi.</Empty>
        ) : (
          <ul className="divide-y divide-slate-200">
            {activity.failures.map((f) => (
              <li key={f.id} className="py-2 text-sm">
                <p className="font-medium text-slate-900">
                  {f.title} — pour {f.recipientName}
                </p>
                <p className="text-red-800">
                  {f.attempts} tentative{f.attempts > 1 ? "s" : ""} · {f.error}
                </p>
                <p className="text-xs text-slate-500">Notification du {formatInstant(f.createdAt, actor.school.timezone)} — elle reste lisible dans l&apos;application.</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
