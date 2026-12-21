import { ROLE_LABELS, ROLES, type Role } from "@/domain/referentiel";

/** Cases des rôles et des cycles suivis, communes à l'autorisation d'une personne et à l'import groupé. */
export function RoleFields({ roles, cycleIds, cycles }: { roles: Role[]; cycleIds: string[]; cycles: { id: string; name: string }[] }) {
  return (
    <>
      <fieldset>
        <legend className="label">Rôles</legend>
        <div className="@container">
          <div className="grid gap-x-4 gap-y-1.5 @sm:grid-cols-2">
            {ROLES.map((role) => (
              <label key={role} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="roles" value={role} defaultChecked={roles.includes(role)} /> {ROLE_LABELS[role]}
              </label>
            ))}
          </div>
        </div>
      </fieldset>
      <fieldset>
        <legend className="label">Cycles suivis (direction du cycle, vie scolaire)</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {cycles.map((cycle) => (
            <label key={cycle.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="cycleIds" value={cycle.id} defaultChecked={cycleIds.includes(cycle.id)} /> {cycle.name}
            </label>
          ))}
        </div>
        <p className="hint">Sans case cochée, la direction de cycle ou la vie scolaire suit tous les cycles. Sans effet pour les autres rôles.</p>
      </fieldset>
    </>
  );
}
