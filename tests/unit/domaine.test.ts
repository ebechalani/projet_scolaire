import { describe, expect, it } from "vitest";
import { computeBudget, formatAmount } from "@/domain/budget";
import { findAmbiguities, selectCircuit, type Rule } from "@/domain/circuit";
import { formatDateLong, formatPeriod, formatTime, monthGrid } from "@/domain/dates";
import { checkCompleteness, emptyFiche, fieldApplies } from "@/domain/fiche";
import { buildCirculaireFacts, renderCirculaireTemplate } from "@/domain/circulaire";
import { circulairePayload } from "@/server/ai/payload";
import { named } from "@/server/db";

const step = (role: "direction_cycle" | "finance" | "chef_etablissement", position: number) => ({
  position,
  role,
  memberId: null,
  label: role,
});

const rules: Rule[] = [
  {
    id: "defaut", name: "Circuit par défaut", actionType: null, cycleId: null, budgetMode: "indifferent",
    criterion: null, currency: null, amountMin: null, amountMax: null, isDefault: true, active: true,
    steps: [step("chef_etablissement", 1)],
  },
  {
    id: "gratuit", name: "Intervention gratuite", actionType: "intervention", cycleId: null, budgetMode: "gratuit",
    criterion: null, currency: null, amountMin: null, amountMax: null, isDefault: false, active: true,
    steps: [step("direction_cycle", 1)],
  },
  {
    id: "sortie300", name: "Sortie ≥ 300 USD", actionType: "sortie", cycleId: null, budgetMode: "montant",
    criterion: "cout_total", currency: "USD", amountMin: 300, amountMax: null, isDefault: false, active: true,
    steps: [step("direction_cycle", 1), step("finance", 2), step("chef_etablissement", 3)],
  },
];

const budgetOf = (school: number, perStudent: number, headcount: number | null, currency = "USD") =>
  computeBudget(
    [
      { label: "École", amount: school, currency, basis: "global", payer: "etablissement" },
      { label: "Familles", amount: perStudent, currency, basis: "par_eleve", payer: "familles" },
    ],
    headcount,
  );

describe("budget", () => {
  it("calcule 240 USD pour les familles et 360 USD au total (scénario 3)", () => {
    const { totals, incomplete } = budgetOf(120, 10, 24);
    expect(incomplete).toBe(false);
    expect(totals).toHaveLength(1);
    expect(totals[0]).toMatchObject({
      currency: "USD", schoolCents: 12000, familiesCents: 24000, totalCents: 36000, familyPerStudentCents: 1000,
    });
    expect(formatAmount(totals[0].totalCents, "USD")).toBe("360 USD");
  });

  it("sépare les devises et n'additionne jamais des montants de devises différentes", () => {
    const { totals } = computeBudget(
      [
        { label: "Bus", amount: 100, currency: "USD", basis: "global", payer: "etablissement" },
        { label: "Goûter", amount: 500000, currency: "LBP", basis: "global", payer: "familles" },
      ],
      10,
    );
    expect(totals.map((t) => [t.currency, t.totalCents])).toEqual([["LBP", 50000000], ["USD", 10000]]);
  });

  it("signale un montant par élève sans effectif au lieu d'inventer un total", () => {
    expect(budgetOf(0, 10, null).incomplete).toBe(true);
  });
});

describe("sélection du circuit", () => {
  const facts = (overrides: object) => ({
    actionType: "sortie" as const, cycleIds: [], budgetStatus: "chiffre" as const, budget: budgetOf(0, 0, 1), ...overrides,
  });

  it("applique les trois visas à une sortie de 300 USD exactement (seuil inclus)", () => {
    const c = selectCircuit(rules, facts({ budget: budgetOf(300, 0, 1) }));
    expect(c.mode).toBe("regle");
    expect(c.steps.map((s) => s.role)).toEqual(["direction_cycle", "finance", "chef_etablissement"]);
  });

  it("retombe sur le circuit par défaut juste en dessous du seuil (299,99 USD)", () => {
    const c = selectCircuit(rules, facts({ budget: budgetOf(299.99, 0, 1) }));
    expect(c.mode).toBe("defaut");
    expect(c.steps.map((s) => s.role)).toEqual(["chef_etablissement"]);
  });

  it("applique le circuit court à une intervention gratuite", () => {
    const c = selectCircuit(rules, facts({ actionType: "intervention", budgetStatus: "gratuit", budget: computeBudget([], null) }));
    expect(c.ruleId).toBe("gratuit");
    expect(c.steps).toHaveLength(1);
  });

  it("distingue un budget inconnu d'une action gratuite : examen explicite", () => {
    const c = selectCircuit(rules, facts({ budgetStatus: "inconnu", budget: computeBudget([], null) }));
    expect(c.mode).toBe("examen_explicite");
    const gratuite = selectCircuit(rules, facts({ budgetStatus: "gratuit", budget: computeBudget([], null) }));
    expect(gratuite.mode).toBe("defaut");
  });

  it("exige un examen explicite si la devise ne permet pas de choisir une règle", () => {
    const c = selectCircuit(rules, facts({ budget: budgetOf(5000000, 0, 1, "LBP") }));
    expect(c.mode).toBe("examen_explicite");
    expect(c.reasons.join(" ")).toContain("LBP");
  });

  it("exige un examen explicite quand deux règles s'appliquent sans priorité", () => {
    const twin: Rule = { ...rules[2], id: "jumelle", name: "Sortie ≥ 200 USD", amountMin: 200 };
    const c = selectCircuit([...rules, twin], facts({ budget: budgetOf(400, 0, 1) }));
    expect(c.mode).toBe("examen_explicite");
    expect(findAmbiguities([...rules, twin])).toHaveLength(1);
    expect(findAmbiguities(rules)).toHaveLength(0);
  });
});

describe("dates en français", () => {
  it("formate les dates et les heures", () => {
    expect(formatDateLong("2027-02-09")).toBe("mardi 9 février 2027");
    expect(formatTime("08:00")).toBe("8 h");
    expect(formatTime("13:30")).toBe("13 h 30");
    expect(formatPeriod("2027-02-09", null, "08:00", "13:00")).toBe("mardi 9 février 2027, de 8 h à 13 h");
  });

  it("construit une grille de mois commençant un lundi", () => {
    const grid = monthGrid(2027, 2);
    expect(grid[0][0]).toBe("2027-02-01");
    expect(grid.flat()).toContain("2027-02-28");
  });
});

describe("fiche action", () => {
  it("masque les champs sans objet et les exclut des contrôles", () => {
    expect(fieldApplies("meetingPoint", "sortie")).toBe(true);
    expect(fieldApplies("meetingPoint", "intervention")).toBe(false);
    expect(fieldApplies("hebergement", "sortie")).toBe(false);
    const fiche = { ...emptyFiche(), actionType: "intervention" as const };
    const fields = checkCompleteness(fiche, computeBudget([], null)).map((m) => m.field);
    expect(fields).not.toContain("meetingPoint");
    expect(fields).not.toContain("transport");
    const sortie = checkCompleteness({ ...fiche, actionType: "sortie" }, computeBudget([], null)).map((m) => m.field);
    expect(sortie).toContain("meetingPoint");
  });
});

describe("circulaire sans IA", () => {
  const fiche = {
    ...emptyFiche(),
    title: "Visite du musée des sciences",
    actionType: "sortie" as const,
    startDate: "2027-02-10",
    startTime: "08:00",
    endTime: "13:00",
    location: "Musée des sciences",
    transport: "Départ en bus",
    budgetStatus: "chiffre" as const,
    notesInternes: "NOTE-INTERNE-CONFIDENTIELLE",
  };
  const facts = buildCirculaireFacts({
    schoolName: "Lycée des Cèdres", fiche, budget: budgetOf(120, 10, 24), classNames: ["4e B"], roomLabel: null,
    organizerName: "Karim Haddad",
  });

  it("annonce 10 USD par élève, sans la part de l'école ni les notes internes", () => {
    const text = renderCirculaireTemplate(facts);
    expect(text).toContain("10 USD par élève");
    expect(text).toContain("mercredi 10 février 2027, de 8 h à 13 h");
    expect(text).not.toContain("120");
    expect(text).not.toContain("360");
    expect(text).not.toContain("NOTE-INTERNE");
  });

  it("écrit « [à compléter] » pour une information absente", () => {
    expect(renderCirculaireTemplate(facts)).toContain("Lieu de rendez-vous : [à compléter]");
  });

  it("n'envoie au fournisseur d'IA que les données destinées aux familles", () => {
    const payload = JSON.stringify(circulairePayload(facts));
    expect(payload).toContain("10 USD par élève");
    expect(payload).not.toContain("NOTE-INTERNE");
    expect(payload).not.toContain("120");
  });
});

describe("paramètres SQL nommés", () => {
  it("numérote les paramètres et respecte les conversions ::type", () => {
    const [sql, values] = named("select :a::text, :b, :a where x = any(:c::uuid[])", { a: 1, b: 2, c: [] });
    expect(sql).toBe("select $1::text, $2, $1 where x = any($3::uuid[])");
    expect(values).toEqual([1, 2, []]);
  });
});
