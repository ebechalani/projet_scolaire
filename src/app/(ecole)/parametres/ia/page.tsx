import { AiTest } from "@/components/ai-test";
import { Alert, Badge, Card } from "@/components/ui";
import { requireAdmin } from "@/server/admin";
import { aiStatus } from "@/server/ai";

export const metadata = { title: "Agent IA" };

export default async function AiSettingsPage() {
  await requireAdmin();
  const status = aiStatus();
  const enabled = status.provider !== "aucun";

  return (
    <div className="space-y-6">
      {status.problem ? (
        <Alert tone="warning" title="Réglage à corriger">
          <p>{status.problem}</p>
        </Alert>
      ) : null}
      <Card
        title="Fournisseur d'IA"
        actions={
          <Badge tone={enabled ? "success" : "neutral"} symbol={enabled ? "✓" : "○"}>
            {enabled ? "Branché" : "Non branché"}
          </Badge>
        }
      >
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Fournisseur</dt>
            <dd className="text-slate-900">{status.providerLabel}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Modèle</dt>
            <dd className="text-slate-900">{status.model ?? "—"}</dd>
          </div>
        </dl>
        <p className="mt-3 text-sm text-slate-700">
          {enabled
            ? "L'agent rédige les documents, prépare la liste de contrôle et met en forme le programme des événements. Chaque résultat est une proposition à relire."
            : "Sans fournisseur, l'application reste entièrement utilisable : les documents, la liste de contrôle et les programmes sont établis à partir des gabarits et des règles de l'application."}
        </p>
        <p className="hint mt-2">
          Le fournisseur et sa clé se règlent dans les variables d&apos;environnement du serveur (AI_PROVIDER, GEMINI_API_KEY ou ANTHROPIC_API_KEY, AI_MODEL) : la clé
          n&apos;est jamais saisie ni affichée dans l&apos;application.
        </p>
        {enabled ? (
          <div className="mt-4 border-t border-slate-200 pt-4">
            <AiTest />
          </div>
        ) : null}
      </Card>

      <Card title="Ce qui est transmis au fournisseur">
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-800">
          <li>Uniquement les informations utiles au texte demandé : intitulé, type d&apos;action, dates et horaires, lieu, classes, programme, besoins exprimés.</li>
          <li>Jamais de liste d&apos;élèves, de photo, de pièce jointe, de remarque interne, de visa ni de détail du budget.</li>
          <li>Pour un document destiné aux familles, seulement ce que les familles liront.</li>
          <li>Rien pendant les tests automatisés ; rien non plus lorsqu&apos;aucun fournisseur n&apos;est branché.</li>
        </ul>
        {status.provider === "gemini" ? (
          <Alert tone="warning" title="Offre gratuite de Gemini : à savoir">
            <p>
              Avec l&apos;offre gratuite de l&apos;API Gemini, Google indique pouvoir utiliser les contenus envoyés pour améliorer ses produits ; ce n&apos;est pas le cas de
              l&apos;offre payante. L&apos;offre gratuite a aussi un quota journalier et n&apos;est pas proposée depuis toutes les régions : si l&apos;essai de connexion
              signale un refus lié à la région, il faut changer la région d&apos;exécution du serveur ou passer à l&apos;offre payante.
            </p>
          </Alert>
        ) : null}
      </Card>
    </div>
  );
}
