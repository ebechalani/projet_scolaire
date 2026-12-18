"use client";

import { useRef } from "react";

type Person = { email: string; displayName: string; alreadyMember: boolean };

/** Liste à cocher des personnes proposées par un import, avec « tout cocher / tout décocher ». */
export function ImportPeople({ people }: { people: Person[] }) {
  const list = useRef<HTMLUListElement>(null);
  const setAll = (checked: boolean) => {
    list.current?.querySelectorAll<HTMLInputElement>('input[name="emails"]:not(:disabled)').forEach((box) => {
      box.checked = checked;
    });
  };
  return (
    <fieldset>
      <legend className="label">Personnes à autoriser</legend>
      <div className="mb-2 flex flex-wrap gap-2">
        <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => setAll(true)}>
          Tout cocher
        </button>
        <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => setAll(false)}>
          Tout décocher
        </button>
      </div>
      <ul ref={list} className="max-h-[28rem] divide-y divide-slate-200 overflow-y-auto rounded-md border border-slate-200">
        {people.map((person) => (
          <li key={person.email}>
            <label className="flex items-start gap-3 px-3 py-2 text-sm">
              <input
                type="checkbox"
                name="emails"
                value={person.email}
                className="mt-1"
                defaultChecked={!person.alreadyMember}
                disabled={person.alreadyMember}
              />
              <span>
                <span className="font-semibold text-slate-900">{person.displayName}</span>
                <span className="block text-slate-600">{person.email}</span>
                {person.alreadyMember ? <span className="block text-slate-700">Autorisation déjà existante — droits inchangés.</span> : null}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
