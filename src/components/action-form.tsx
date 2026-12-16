"use client";

import { createContext, Fragment, useActionState, useContext, useTransition, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { ActionState } from "@/server/action";

type ServerAction = (state: ActionState, formData: FormData) => Promise<ActionState>;

/** Envoi en cours dans le formulaire englobant (voir ActionForm). */
const PendingContext = createContext(false);

export function SubmitButton({ children, className = "btn-primary", confirm, name, value }: { children: ReactNode; className?: string; confirm?: string; name?: string; value?: string }) {
  const status = useFormStatus();
  const pending = useContext(PendingContext) || status.pending;
  return (
    <button
      type="submit"
      name={name}
      value={value}
      className={className}
      disabled={pending}
      onClick={(event) => {
        if (confirm && !window.confirm(confirm)) event.preventDefault();
      }}
    >
      {pending ? "En cours…" : children}
    </button>
  );
}

/**
 * Formulaire relié à une action serveur : affiche le message de succès ou
 * d'erreur renvoyé. Après un succès, les champs sont recréés avec les valeurs à
 * jour ; après une erreur, la saisie de l'utilisateur est conservée telle quelle.
 */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess = true,
  hideSuccess = false,
}: {
  action: ServerAction;
  children: ReactNode;
  className?: string;
  /** À désactiver pour un formulaire dont les champs sont pilotés par un état React. */
  resetOnSuccess?: boolean;
  hideSuccess?: boolean;
}) {
  // « epoch » compte les succès : il sert de clé pour recréer les champs.
  const [{ result: state, epoch }, formAction, pending] = useActionState(
    async (previous: { result: ActionState; epoch: number }, data: FormData) => {
      const result = await action(previous.result, data);
      return { result, epoch: previous.epoch + (result?.ok && resetOnSuccess ? 1 : 0) };
    },
    { result: null, epoch: 0 },
  );
  const [, startTransition] = useTransition();
  return (
    <form
      action={formAction}
      className={className}
      onSubmit={(event) => {
        // Envoi piloté ici : sans cela, le formulaire serait vidé même en cas d'erreur.
        event.preventDefault();
        const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
        startTransition(() => formAction(data));
      }}
    >
      <PendingContext value={pending}>
        <Fragment key={epoch}>{children}</Fragment>
      </PendingContext>
      {state?.error ? (
        <p role="alert" className="mt-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
          <strong>Erreur — </strong>
          {state.error}
        </p>
      ) : null}
      {state?.ok && !hideSuccess ? (
        <p role="status" className="mt-2 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <strong>✓ </strong>
          {state.ok}
        </p>
      ) : null}
    </form>
  );
}
