export type AppErrorCode = "non_connecte" | "non_autorise" | "introuvable" | "invalide" | "conflit";

/** Erreur métier dont le message peut être montré tel quel à l'utilisateur. */
export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly details?: unknown;

  constructor(code: AppErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.details = details;
  }
}

export const refuse = (message = "Vous n'avez pas le droit d'effectuer cette action.") =>
  new AppError("non_autorise", message);
export const introuvable = (message = "Élément introuvable.") => new AppError("introuvable", message);
export const invalide = (message: string, details?: unknown) => new AppError("invalide", message, details);
export const conflit = (message: string) => new AppError("conflit", message);
