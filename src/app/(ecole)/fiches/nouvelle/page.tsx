import Link from "next/link";
import { createFicheAction } from "@/app/actions/projects";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Alert, Card, Field, PageHeader } from "@/components/ui";
import { formatDateLong, isIsoDate } from "@/domain/dates";
import { hasRole } from "@/server/actor";
import { requireActor } from "@/server/auth/session";

export const metadata = { title: "Nouvelle fiche action" };

export default async function NewFichePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor();
  const params = await searchParams;
  const date = typeof params.date === "string" && isIsoDate(params.date) ? params.date : "";

  if (!hasRole(actor, "enseignant")) {
    return (
      <>
        <PageHeader title="Nouvelle fiche action" />
        <Alert tone="warning" title="Création réservée aux enseignants">
          <p>Votre rôle dans cet établissement ne permet pas de créer une fiche action. L&apos;administrateur local peut vous attribuer le rôle d&apos;enseignant.</p>
        </Alert>
      </>
    );
  }
  return (
    <>
      <PageHeader
        title="Nouvelle fiche action"
        subtitle="Un intitulé suffit pour commencer : le brouillon est enregistré et vous pourrez le reprendre à tout moment."
      />
      <div className="max-w-2xl">
        <Card>
          <ActionForm action={createFicheAction} className="space-y-4">
            <Field label="Intitulé de l'action" htmlFor="title" required>
              <input id="title" name="title" className="input" required minLength={2} maxLength={200} autoFocus />
            </Field>
            <Field
              label="Date envisagée"
              htmlFor="startDate"
              hint={date ? `Date choisie dans le calendrier : ${formatDateLong(date)}. Vous pourrez la modifier.` : "Facultative à ce stade."}
            >
              <input id="startDate" name="startDate" type="date" className="input" defaultValue={date} />
            </Field>
            <div className="flex flex-wrap gap-2">
              <SubmitButton>Créer le brouillon</SubmitButton>
              <Link href="/accueil" className="btn-secondary">
                Annuler
              </Link>
            </div>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
