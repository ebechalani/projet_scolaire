// Règles métier du deuxième lot, sans base de données.

import { describe, expect, it } from "vitest";
import { buildDocumentExport, exportFileName } from "@/domain/export";
import { matchPeriod, matchPeriods, type Period } from "@/domain/periodes";
import { allowedTransitions, dueDateFrom, isLate, sanitizeProposal, taskProgress } from "@/domain/taches";
import { computeBudget } from "@/domain/budget";
import { extractAmounts, extractDates, extractTimes, normalizeText, verifyDocument, type VerificationFacts } from "@/domain/verification";
import { buildEmail } from "@/server/services/emails";
import { fitLogo, prepareLogo } from "@/server/export/image";
import { renderDocx } from "@/server/export/docx";
import { renderPdf } from "@/server/export/pdf";
import { emailConfig } from "@/server/env";

describe("vérification du dossier — lecture d'un texte", () => {
  it("repère les dates écrites en toutes lettres ou en chiffres", () => {
    const dates = extractDates("Sortie le mardi 9 février 2027, réunion le 1er mars ; retour du coupon avant le 02/02/2027. Référence 12.5.");
    expect(dates.map((d) => `${d.day}/${d.month}/${d.year}`)).toEqual(["9/2/2027", "1/3/null", "2/2/2027"]);
  });

  it("repère les heures dans leurs différentes écritures, sans confondre avec d'autres nombres", () => {
    expect(extractTimes("Départ à 8 h, retour vers 13h30 (ou 13:45). 24 élèves, 10 USD.")).toEqual(["08:00", "13:30", "13:45"]);
    expect(extractTimes("Rendez-vous devant le hall H2 avec 3 heures de visite.")).toEqual([]);
  });

  it("admet une classe dont le cours est perturbé dans une note au personnel, pas dans une circulaire", () => {
    const facts: VerificationFacts = {
      startDate: "2027-03-04", endDate: "2027-03-04", extraDates: [], startTime: "10:00", endTime: "12:00",
      classNames: ["6e A"], otherClassNames: ["6e A", "5e A", "4e B"], disruptedClassNames: ["5e A"],
      places: ["Salle polyvalente"], meetingPoint: null, budgetStatus: "gratuit", budget: computeBudget([], null),
      familyContribution: "", currencies: ["USD"],
    };
    const text = "Atelier le jeudi 4 mars 2027, de 10 h à 12 h, en salle polyvalente, pour la 6e A. La 5e A est sans enseignante de 11 h à 12 h.";
    const classFindings = (kind: "note_personnel" | "circulaire", content: string) =>
      verifyDocument(content, facts, kind).filter((f) => f.field === "classe");
    expect(classFindings("note_personnel", text)).toEqual([]);
    expect(classFindings("circulaire", text).map((f) => f.documentValue)).toEqual(["5e A"]);
    expect(classFindings("note_personnel", `${text} La 4e B est aussi concernée.`).map((f) => f.documentValue)).toEqual(["4e B"]);
  });

  it("repère les montants avec leur devise", () => {
    const amounts = extractAmounts("Participation : 10 USD par élève, soit 1 200,50 USD au total ; goûter 3 $.", ["USD", "LBP"]);
    expect(amounts.map((a) => `${a.currency}:${a.cents}`)).toEqual(["USD:1000", "USD:120050", "USD:300"]);
    expect(extractAmounts("24 élèves de 4e B", ["USD"])).toEqual([]);
  });

  it("compare les lieux sans tenir compte de la casse ni des accents", () => {
    expect(normalizeText("  Musée des Sciences. ")).toBe("musee des sciences");
  });
});

describe("périodes du calendrier", () => {
  const exams: Period = { id: "p1", label: "Examens", kind: "bloquee", startDate: "2027-02-08", endDate: "2027-02-12", reason: "Épreuves", levelIds: ["terminale"], actionTypes: [] };
  const target = { startDate: "2027-02-10", endDate: null, actionType: "intervention" as const, levelIds: ["sixieme"] };

  it("ne concerne que les niveaux et les types visés", () => {
    expect(matchPeriod(exams, target)).toBeNull();
    expect(matchPeriod(exams, { ...target, levelIds: ["sixieme", "terminale"] })?.effect).toBe("blocage");
    expect(matchPeriod({ ...exams, levelIds: [], actionTypes: ["voyage"] }, target)).toBeNull();
    expect(matchPeriod({ ...exams, levelIds: [], actionTypes: ["voyage"] }, { ...target, actionType: null })).toBeNull();
    expect(matchPeriod({ ...exams, levelIds: [] }, target)?.effect).toBe("blocage");
  });

  it("tient compte des dates de l'action, bornes incluses", () => {
    expect(matchPeriod(exams, { ...target, levelIds: ["terminale"], startDate: "2027-02-12" })).not.toBeNull();
    expect(matchPeriod(exams, { ...target, levelIds: ["terminale"], startDate: "2027-02-13" })).toBeNull();
    expect(matchPeriod(exams, { ...target, levelIds: ["terminale"], startDate: "2027-02-05", endDate: "2027-02-08" })).not.toBeNull();
    expect(matchPeriod(exams, { ...target, startDate: null })).toBeNull();
  });

  it("n'affirme pas un blocage quand la fiche ne désigne aucune classe", () => {
    const match = matchPeriod(exams, { ...target, levelIds: [] });
    expect(match?.effect).toBe("alerte");
    expect(match?.note).toContain("aucune classe");
  });

  it("présente les blocages avant les alertes", () => {
    const sensible: Period = { ...exams, id: "p2", kind: "sensible", levelIds: [], startDate: "2027-02-01" };
    expect(matchPeriods([sensible, exams], { ...target, levelIds: ["terminale"] }).map((m) => m.period.id)).toEqual(["p1", "p2"]);
  });
});

describe("tâches", () => {
  const nobody = { manager: false, assignee: false, validator: false };

  it("calcule l'échéance à partir de la date de l'action, sans jamais en inventer", () => {
    expect(dueDateFrom("2027-03-10", 7)).toBe("2027-03-03");
    expect(dueDateFrom(null, 7)).toBeNull();
    expect(dueDateFrom("2027-03-10", null)).toBeNull();
  });

  it("réserve la fin d'une tâche validée à son validateur ou à l'équipe", () => {
    expect(allowedTransitions({ status: "en_cours", hasValidator: true }, { ...nobody, assignee: true })).toEqual(["a_faire", "a_verifier"]);
    expect(allowedTransitions({ status: "en_cours", hasValidator: false }, { ...nobody, assignee: true })).toEqual(["a_faire", "terminee"]);
    expect(allowedTransitions({ status: "a_verifier", hasValidator: true }, { ...nobody, validator: true })).toEqual(["terminee", "en_cours"]);
    expect(allowedTransitions({ status: "en_cours", hasValidator: true }, { ...nobody, validator: true })).toEqual([]);
    expect(allowedTransitions({ status: "en_cours", hasValidator: true }, nobody)).toEqual([]);
    expect(allowedTransitions({ status: "a_faire", hasValidator: false }, { ...nobody, manager: true })).toEqual(["en_cours", "terminee"]);
  });

  it("mesure la progression et les retards", () => {
    const tasks = [
      { status: "terminee" as const, dueDate: "2027-01-01" },
      { status: "en_cours" as const, dueDate: "2027-01-01" },
      { status: "a_faire" as const, dueDate: "2027-02-01" },
      { status: "a_faire" as const, dueDate: null },
    ];
    expect(taskProgress(tasks, "2027-01-15")).toEqual({ total: 4, done: 1, late: 1, percent: 25 });
    expect(isLate({ status: "a_faire", dueDate: "2027-01-15" }, "2027-01-15")).toBe(false);
  });

  it("écarte d'une proposition de l'IA tout ce qui n'est pas attendu", () => {
    expect(sanitizeProposal({ titre: "Réserver le bus", description: 12, jours_avant: "7", role: "administrateur_supreme", responsable: "Karim" }, "2027-03-10")).toEqual({
      title: "Réserver le bus",
      description: "",
      dueDate: null,
      role: null,
    });
    expect(sanitizeProposal("Réserver le bus", "2027-03-10")).toBeNull();
    expect(sanitizeProposal({ titre: "ab" }, "2027-03-10")).toBeNull();
  });
});

describe("exports", () => {
  const school = { name: "Lycée des Cèdres", address: "Rue fictive", contact: null, brandColor: "#1d4ed8" };

  it("produit un nom de fichier sûr", () => {
    expect(exportFileName("Circulaire aux parents — Visite du musée (4e B) / été")).toBe("Circulaire-aux-parents-Visite-du-musee-4e-B-ete");
    expect(exportFileName("../../…")).toBe("document");
  });

  it("identifie clairement un document non finalisé ou à revérifier", async () => {
    const base = { school, title: "Circulaire", content: "Madame, Monsieur,\nBonjour.", today: "2027-02-01" };
    expect(buildDocumentExport({ ...base, finalized: true, needsReview: false }).draftNotice).toBeNull();
    expect(buildDocumentExport({ ...base, finalized: false, needsReview: false }).draftNotice).toContain("non finalisé");
    const review = buildDocumentExport({ ...base, finalized: true, needsReview: true });
    expect(review.draftNotice).toContain("à revérifier");
    expect((await renderDocx(review, null)).subarray(0, 2).toString("latin1")).toBe("PK");
    expect((await renderPdf(review, null)).subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  it("n'intègre un logo que s'il est lisible par Word et PDF", () => {
    const png = Buffer.alloc(32);
    png.writeUInt32BE(0x89504e47, 0);
    png.writeUInt32BE(400, 16);
    png.writeUInt32BE(100, 20);
    const logo = prepareLogo({ data: png, mime: "image/png" });
    expect(logo).toMatchObject({ type: "png", width: 400, height: 100 });
    expect(fitLogo(logo!, 50, 120)).toEqual({ width: 120, height: 30 });
    expect(prepareLogo({ data: png, mime: "image/webp" })).toBeNull();
    expect(prepareLogo({ data: Buffer.from("pas une image"), mime: "image/png" })).toBeNull();
    expect(prepareLogo(null)).toBeNull();
  });
});

describe("e-mails", () => {
  it("renvoie vers l'application sans jamais accepter d'adresse externe", () => {
    const message = buildEmail({ to: "lea@example.org", recipientName: "Léa <Martin>", schoolName: "Lycée", title: "Tâche à réaliser", body: "Détail & suite", href: "/taches#tache-1" });
    expect(message.subject).toBe("[Lycée] Tâche à réaliser");
    expect(message.text).toContain("http://localhost:3000/taches#tache-1");
    expect(message.html).toContain("Léa &lt;Martin&gt;");
    expect(message.html).toContain("Détail &amp; suite");
    const external = buildEmail({ to: "a@example.org", recipientName: "A", schoolName: "Lycée", title: "T", body: null, href: "https://exemple.invalid/piege" });
    expect(external.text).toContain("http://localhost:3000/");
    expect(external.text).not.toContain("exemple.invalid");
  });

  it("aucun envoi n'est configuré pendant les tests, quelle que soit la configuration", () => {
    process.env.EMAIL_PROVIDER = "smtp";
    process.env.SMTP_HOST = "smtp.exemple.invalid";
    process.env.EMAIL_FROM = "projets@exemple.invalid";
    try {
      expect(emailConfig()).toEqual({ provider: "aucun" });
    } finally {
      delete process.env.EMAIL_PROVIDER;
      delete process.env.SMTP_HOST;
      delete process.env.EMAIL_FROM;
    }
  });
});
