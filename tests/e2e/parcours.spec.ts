import { expect, test, type Browser, type Page } from "@playwright/test";

// Scénarios de démonstration du cahier des charges, joués dans le navigateur
// avec des identités fictives, sur une base dédiée (aucun service externe).

test.describe.configure({ mode: "serial" });

const TITLE = "Visite du musée des sciences";
let dossierUrl = "";

async function connect(browser: Browser, name: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByText(/^Environnement de test local/)).toBeVisible();
  await page.getByRole("button", { name: new RegExp(name) }).click();
  // Un seul établissement : entrée directe. Aucun (ou plusieurs) : page « Mon accès ».
  await page.waitForURL(/\/(espaces|accueil)$/);
  return page;
}

/** Personne rattachée à un seul établissement : elle arrive sur l'accueil sans rien choisir. */
async function enter(browser: Browser, name: string): Promise<Page> {
  const page = await connect(browser, name);
  await page.waitForURL("**/accueil");
  return page;
}

const rubrique = (page: Page, label: RegExp) => page.getByRole("navigation", { name: "Rubriques de la fiche" }).getByRole("button", { name: label });
/** Étapes de la version en cours portant un visa accordé. */
const grantedSteps = (page: Page) => page.locator("section", { hasText: "version en cours" }).locator("ol > li").filter({ hasText: "Visa accordé" });
const saved = (page: Page) => expect(page.getByText(/Enregistré à/)).toBeVisible();

async function decide(page: Page, button: string, comment = "") {
  await page.goto(`${dossierUrl}/validations`);
  await expect(page.getByText(/Votre décision/)).toBeVisible();
  if (comment) await page.getByLabel("Commentaire").fill(comment);
  await page.getByRole("button", { name: button, exact: true }).click();
  await expect(page.getByText(/Votre décision/)).toHaveCount(0);
}

test("scénarios 3 à 7 : fiche, budget, chevauchement, circuit à trois visas, documents, tâches, pièces, exports, isolation", async ({ browser }) => {
  // ── L'enseignant prépare sa fiche ───────────────────────────────────────────
  const karim = await enter(browser, "Karim Haddad");
  await expect(karim.getByRole("heading", { name: "Calendrier des actions" })).toBeVisible();
  await karim.getByRole("link", { name: "Nouvelle fiche action" }).first().click();
  await karim.getByLabel("Intitulé de l'action").fill(TITLE);
  await karim.getByRole("button", { name: "Créer le brouillon" }).click();
  await karim.waitForURL(/\/fiches\/[0-9a-f-]{36}\/fiche/);
  dossierUrl = karim.url().replace(/\/fiche(\?.*)?$/, "");

  await karim.getByRole("radio", { name: /^Sortie/ }).check();
  await rubrique(karim, /Pourquoi/).click();
  // Rubriques du formulaire papier de l'établissement, dont les objectifs visés du projet d'établissement.
  await karim.getByLabel("Culture scientifique", { exact: true }).check();
  await karim.getByLabel("Renforcer la culture scientifique", { exact: true }).check();
  await karim.locator("#f-objectifs").fill("Relier les expériences observées au programme de sciences de l'année.");
  await rubrique(karim, /Pour qui/).click();
  await karim.getByLabel("4e B", { exact: true }).check();
  await karim.locator("#f-headcount").fill("24");
  await rubrique(karim, /Quoi \?/).click();
  await karim.locator("#f-description").fill("Visite guidée du musée suivie d'un atelier d'expériences.");
  await karim.locator("#f-startDate").fill("2027-02-09");
  await karim.locator("#f-startTime").fill("08:00");
  await karim.locator("#f-endTime").fill("13:00");
  await karim.locator("#f-location").fill("Musée des sciences");
  await karim.locator("#f-transport").fill("Départ en bus");
  await karim.locator("#f-meetingPoint").fill("Devant l'établissement");
  await rubrique(karim, /Moyens/).click();
  await karim.locator("#f-notesInternes").fill("NOTE-INTERNE-CONFIDENTIELLE : prévoir un accompagnateur de plus.");

  // Reprise du brouillon : l'enregistrement automatique survit à un rechargement.
  await saved(karim);
  await karim.reload();
  await rubrique(karim, /Quoi \?/).click();
  await expect(karim.locator("#f-location")).toHaveValue("Musée des sciences");

  // Récapitulatif : le budget manque, le lien ramène à la rubrique concernée.
  await rubrique(karim, /Récapitulatif/).click();
  await expect(karim.getByText(/à compléter avant le dépôt/)).toBeVisible();
  await expect(karim.getByRole("button", { name: "Déposer la fiche" })).toBeDisabled();
  await karim.getByRole("button", { name: /Indiquez si l'action est gratuite/ }).click();

  // Scénario 3 : 120 USD pour l'école, 10 USD par élève pour les familles.
  await karim.getByLabel("Budget chiffré").check();
  await karim.getByRole("button", { name: "Ajouter une ligne de budget" }).click();
  const school = karim.getByRole("group", { name: "Ligne de budget 1" });
  await school.getByLabel("Libellé").fill("Transport en bus");
  await school.getByRole("spinbutton", { name: "Montant" }).fill("120");
  await karim.getByRole("button", { name: "Ajouter une ligne de budget" }).click();
  const families = karim.getByRole("group", { name: "Ligne de budget 2" });
  await families.getByLabel("Libellé").fill("Entrées au musée");
  await families.getByRole("spinbutton", { name: "Montant" }).fill("10");
  await families.getByLabel(/^Base/).selectOption("par_eleve");
  await families.getByLabel(/^À la charge de/).selectOption("familles");
  const totals = karim.locator("dl", { hasText: "Coût total (USD)" });
  await expect(totals).toContainText("360 USD");
  await expect(totals).toContainText("240 USD");
  await expect(totals).toContainText("120 USD");
  await expect(totals).toContainText("10 USD");
  await saved(karim);

  // Scénario 4 : la 4e B a déjà une sortie de 10 h à 11 h ce jour-là.
  await rubrique(karim, /Récapitulatif/).click();
  await expect(karim.getByText("La fiche est complète.")).toBeVisible();
  await expect(karim.getByText("Chevauchement possible avec une autre action")).toBeVisible();
  await rubrique(karim, /Quoi \?/).click();
  await karim.locator("#f-startDate").fill("2027-02-10");
  await rubrique(karim, /Récapitulatif/).click();
  await expect(karim.getByText("Chevauchement possible avec une autre action")).toHaveCount(0);
  await saved(karim);

  // Scénario 5 : dépôt, circuit à trois visas (coût total ≥ 300 USD dans le jeu de test).
  await karim.getByRole("button", { name: "Déposer la fiche" }).click();
  await karim.waitForURL("**/validations");
  await expect(karim.getByText(/Sortie à partir de 300 USD/).first()).toBeVisible();
  await expect(karim.getByText("Reçue, non ouverte").first()).toBeVisible();
  // L'organisateur ne peut ni valider sa demande ni modifier la section financière.
  await expect(karim.getByText(/Votre décision/)).toHaveCount(0);
  await karim.goto(`${dossierUrl}/budget`);
  await expect(karim.getByText("Section réservée au service financier")).toBeVisible();
  await expect(karim.getByRole("button", { name: "Enregistrer la section financière" })).toHaveCount(0);

  // La direction ouvre le dossier (« en cours d'examen ») puis demande un complément motivé.
  const rima = await enter(browser, "Rima Saad");
  await rima.goto("/fiches?vue=a-valider");
  await rima.getByRole("link", { name: TITLE }).click();
  await expect(rima.getByText("En cours d'examen").first()).toBeVisible();
  await decide(rima, "Demander des compléments", "Merci de préciser le lieu de rendez-vous exact.");
  await expect(rima.getByText("Compléments demandés").first()).toBeVisible();

  // L'enseignant corrige et redépose : la fiche revient directement à la direction.
  await karim.goto(dossierUrl);
  await expect(karim.getByText("Merci de préciser le lieu de rendez-vous exact.").first()).toBeVisible();
  await karim.goto(`${dossierUrl}/fiche?etape=quoi&champ=meetingPoint`);
  await karim.locator("#f-meetingPoint").fill("Portail principal, côté parking des bus, à 7 h 45");
  await saved(karim);
  await rubrique(karim, /Récapitulatif/).click();
  await karim.getByRole("button", { name: "Redéposer la fiche" }).click();
  await karim.waitForURL("**/validations");
  await expect(karim.getByText("Version 2 — version en cours")).toBeVisible();

  // Trois visas dans l'ordre configuré.
  await decide(rima, "Valider");
  const georges = await enter(browser, "Georges Nassar");
  await decide(georges, "Valider");
  // Le service financier, lui, dispose de sa section réservée.
  await georges.goto(`${dossierUrl}/budget`);
  await expect(georges.getByRole("button", { name: "Enregistrer la section financière" })).toBeVisible();
  const hala = await enter(browser, "Hala Farah");
  await decide(hala, "Valider");
  await expect(hala.getByText("Validée").first()).toBeVisible();

  // Après déconnexion et reconnexion : version, date, avis et historique conservés.
  await karim.getByRole("button", { name: "Se déconnecter" }).click();
  await karim.waitForURL((url) => url.pathname === "/");
  await karim.getByRole("button", { name: /Karim Haddad/ }).click();
  await karim.waitForURL("**/accueil");
  await karim.goto(`${dossierUrl}/validations`);
  await expect(karim.getByText("mercredi 10 février 2027", { exact: false }).first()).toBeVisible();
  await expect(karim.getByText("Version 2 — version en cours")).toBeVisible();
  await expect(grantedSteps(karim)).toHaveCount(3);
  await expect(karim.getByText("« Merci de préciser le lieu de rendez-vous exact. »")).toBeVisible();
  await expect(karim.getByText(/Dernier visa accordé/)).toBeVisible();

  // Notification interne, puis circulaire générée sans IA.
  await karim.goto("/notifications");
  await expect(karim.getByText(/validée/i).first()).toBeVisible();
  await karim.goto(`${dossierUrl}/documents`);
  await karim.getByRole("button", { name: "Préparer un document" }).click();
  await expect(karim.getByText("Généré sans IA").first()).toBeVisible();
  const content = karim.getByLabel("Texte proposé (modifiable)");
  await expect(content).toHaveValue(/10 USD par élève/);
  await expect(content).toHaveValue(/mercredi 10 février 2027/);
  // Ni notes internes, ni part de l'établissement, ni coût total dans le courrier aux familles.
  await expect(content).not.toHaveValue(/NOTE-INTERNE/);
  await expect(content).not.toHaveValue(/120|360|240/);
  await karim.getByRole("button", { name: "Intégrer ce document au dossier" }).click();
  await karim.waitForURL(/\/documents\/[0-9a-f-]{36}$/);
  await expect(karim.getByRole("button", { name: "Marquer comme finalisé" })).toBeVisible();

  // ── Scénario 7 : le courrier mentionne encore le 9 février ──────────────────
  const documentUrl = karim.url();
  const texte = karim.locator('textarea[name="content"]');
  await texte.fill((await texte.inputValue()).replace("mercredi 10 février 2027", "mardi 9 février 2027"));
  await karim.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(karim.getByText(/version 2/).first()).toBeVisible();
  await karim.goto(`${dossierUrl}/documents`);
  await karim.getByRole("link", { name: "Vérifier le dossier" }).click();
  const rapport = karim.locator("#verification");
  await expect(rapport.getByText("Contradiction — Date")).toBeVisible();
  // Les deux valeurs sont montrées : celle de la fiche et celle du courrier.
  await expect(rapport).toContainText("mercredi 10 février 2027");
  await expect(rapport).toContainText("9 février 2027");

  // Une tâche proposée n'est attribuée à un collègue qu'après confirmation.
  const sami = await enter(browser, "Sami Rahme");
  await karim.goto(`${dossierUrl}/taches`);
  await karim.getByRole("button", { name: "Proposer les tâches" }).click();
  const proposition = karim.locator("li", { hasText: "Proposition — non enregistrée" }).first();
  await expect(proposition).toBeVisible();
  const tache = await proposition.getByLabel("Intitulé").inputValue();
  const samiId = await proposition.locator('select[name="assigneeId"] option', { hasText: "Sami Rahme" }).getAttribute("value");
  await proposition.locator('select[name="assigneeId"]').selectOption(samiId);
  await sami.goto("/taches");
  await expect(sami.getByText("Aucune tâche ne vous est confiée pour le moment.")).toBeVisible();
  await proposition.getByRole("button", { name: "Accepter cette tâche" }).click();
  const liste = karim.locator("section", { hasText: "Tâches du projet" }).first();
  await expect(liste.getByText(tache)).toBeVisible();
  await expect(liste).toContainText("Sami Rahme");
  // Le responsable voit sa tâche (et en est prévenu) sans accéder au dossier.
  await sami.reload();
  await expect(sami.getByText(tache)).toBeVisible();
  await sami.goto("/notifications");
  await expect(sami.getByText(tache).first()).toBeVisible();
  await sami.goto("/taches");
  await sami.getByRole("button", { name: "Marquer comme terminée" }).click();
  await expect(sami.getByText("Terminée").first()).toBeVisible();
  await karim.reload();
  await expect(karim.getByText(/1 tâche terminée sur 1/)).toBeVisible();

  // Pièce jointe privée, puis exports Word et PDF de la fiche et du courrier.
  await karim.goto(`${dossierUrl}/documents`);
  await karim.locator('input[type="file"]').setInputFiles({
    name: "devis.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"),
  });
  await karim.getByLabel("Intitulé (facultatif)").fill("Devis du transporteur");
  await karim.getByRole("button", { name: "Joindre au dossier" }).click();
  const piece = karim.getByRole("link", { name: "Devis du transporteur" });
  await expect(piece).toBeVisible();
  const api = (url: string) => url.replace("/fiches/", "/api/fiches/");
  const prives = [
    new URL((await piece.getAttribute("href")) ?? "", dossierUrl).toString(),
    `${api(dossierUrl)}/export?format=docx`,
    `${api(dossierUrl)}/export?format=pdf`,
    `${api(documentUrl)}/export?format=docx`,
    `${api(documentUrl)}/export?format=pdf`,
  ];
  for (const url of prives) {
    const response = await karim.request.get(url);
    expect(response.status(), `organisateur sur ${url}`).toBe(200);
    expect(response.headers()["content-disposition"]).toMatch(/^attachment/);
    const head = (await response.body()).subarray(0, 4).toString("latin1");
    expect(head).toBe(url.includes("format=docx") ? "PK\u0003\u0004" : "%PDF");
  }

  // ── Scénario 6 : isolation entre établissements, y compris par lien direct ──
  const sarah = await enter(browser, "Sarah Mansour");
  for (const path of ["", "/fiche", "/budget", "/validations", "/documents", "/taches", "/versions/1"]) {
    const response = await sarah.goto(dossierUrl + path);
    expect(response?.status(), `école B sur ${path || "/"}`).toBe(404);
  }
  expect((await sarah.goto(documentUrl))?.status()).toBe(404);
  // Pièces et exports : même réponse pour une autre école, un collègue étranger au projet ou un visiteur anonyme.
  const anonyme = await (await browser.newContext()).newPage();
  for (const url of prives) {
    for (const [qui, page] of [["école B", sarah], ["collègue hors projet", sami], ["anonyme", anonyme]] as const) {
      expect((await page.request.get(url, { maxRedirects: 0 })).status(), `${qui} sur ${url}`).toBe(404);
    }
  }
  await sarah.goto("/taches");
  await expect(sarah.getByText(tache)).toHaveCount(0);
  await sarah.goto(`/fiches?vue=toutes&q=${encodeURIComponent("musée")}`);
  await expect(sarah.getByText(TITLE)).toHaveCount(0);
  await sarah.goto("/accueil?date=2027-02-10&vue=liste");
  await expect(sarah.getByText(TITLE)).toHaveCount(0);

  // Même organisation Microsoft, mais aucune autorisation locale : aucun dossier.
  const paul = await connect(browser, "Paul Visiteur");
  await paul.waitForURL("**/espaces");
  await expect(paul.getByText("Aucun établissement ne vous a autorisé")).toBeVisible();
  await paul.goto(dossierUrl);
  await paul.waitForURL("**/espaces");

  // Un collègue étranger au projet voit le créneau au calendrier, pas le dossier.
  await sami.goto("/accueil?date=2027-02-10&vue=liste");
  await expect(sami.getByText(TITLE)).toBeVisible();
  expect((await sami.goto(dossierUrl))?.status()).toBe(404);
});

test("deuxième lot : période bloquée, dérogation nominative tracée et suivi de la vie scolaire", async ({ browser }) => {
  // Les examens blancs de terminale (8–12 février 2027) bloquent le dépôt pour ce niveau.
  const lea = await enter(browser, "Léa Martin");
  await lea.getByRole("link", { name: "Nouvelle fiche action" }).first().click();
  await lea.getByLabel("Intitulé de l'action").fill("Conférence sur l'orientation");
  await lea.getByRole("button", { name: "Créer le brouillon" }).click();
  await lea.waitForURL(/\/fiches\/[0-9a-f-]{36}\/fiche/);
  const conference = lea.url().replace(/\/fiche(\?.*)?$/, "");
  await lea.getByRole("radio", { name: /^Intervention/ }).check();
  await rubrique(lea, /Pourquoi/).click();
  await lea.locator("#f-objectifs").fill("Préparer les choix d'orientation après le baccalauréat.");
  await rubrique(lea, /Pour qui/).click();
  await lea.getByLabel("Tle A", { exact: true }).check();
  await lea.locator("#f-headcount").fill("20");
  await rubrique(lea, /Quoi \?/).click();
  await lea.locator("#f-description").fill("Conférence d'une heure avec une conseillère d'orientation.");
  await lea.locator("#f-startDate").fill("2027-02-09");
  await lea.locator("#f-startTime").fill("10:00");
  await lea.locator("#f-endTime").fill("11:00");
  await lea.locator("#f-location").fill("Amphithéâtre");
  await rubrique(lea, /Budget/).click();
  await lea.getByLabel("Action gratuite").check();
  await saved(lea);
  await rubrique(lea, /Récapitulatif/).click();
  await expect(lea.getByText("La fiche est complète.")).toBeVisible();
  await expect(lea.getByText(/Dépôt impossible — Période bloquée : Examens blancs de terminale/)).toBeVisible();
  await expect(lea.getByRole("button", { name: "Déposer la fiche" })).toBeDisabled();

  // La même semaine ne bloque pas une action de quatrième : la sortie de Karim a été déposée plus haut.
  // L'administration accorde une dérogation nominative et motivée.
  const nadine = await enter(browser, "Nadine Khoury");
  await nadine.goto("/parametres/calendrier");
  const periode = nadine.locator("li", { hasText: "Examens blancs de terminale" }).first();
  await periode.getByLabel("Personne").selectOption({ label: "Léa Martin" });
  await periode.getByLabel("Motif de la dérogation").fill("Conférencière disponible ce seul jour.");
  await periode.getByRole("button", { name: "Accorder" }).click();
  await expect(periode.getByText(/Conférencière disponible ce seul jour/)).toBeVisible();

  // Second logo de l'en-tête des documents (réseau, partenaire) : réglé par l'administration, propre à l'école.
  await nadine.goto("/parametres");
  await nadine.locator("#logo-partenaire").setInputFiles({
    name: "reseau.png",
    mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"),
  });
  await nadine.getByRole("button", { name: "Enregistrer le second logo" }).click();
  await expect(nadine.getByRole("img", { name: "Second logo de l'en-tête" })).toBeVisible();
  expect((await nadine.request.get("/api/logo?emplacement=partenaire")).status()).toBe(200);
  const sarah = await enter(browser, "Sarah Mansour");
  expect((await sarah.request.get("/api/logo?emplacement=partenaire")).status()).toBe(404);
  // La fiche s'exporte avec cet en-tête.
  const exportPdf = await lea.request.get(`${conference.replace("/fiches/", "/api/fiches/")}/export?format=pdf`);
  expect(exportPdf.status()).toBe(200);
  expect((await exportPdf.body()).subarray(0, 4).toString("latin1")).toBe("%PDF");

  await lea.reload();
  await rubrique(lea, /Récapitulatif/).click();
  await expect(lea.getByText("Dérogation accordée")).toBeVisible();
  await lea.getByRole("button", { name: "Déposer la fiche" }).click();
  await lea.waitForURL("**/validations");
  await lea.goto(conference);
  await expect(lea.getByText(/Dérogation/).first()).toBeVisible();
  await expect(lea.getByText(/Conférencière disponible ce seul jour/).first()).toBeVisible();

  // Vie scolaire : l'atelier validé de Léa perturbe deux cours ; rien n'est « prévu » sans saisie humaine.
  const karim = await enter(browser, "Karim Haddad");
  await karim.goto("/vie-scolaire");
  await expect(karim.getByText("Cette page est réservée à la vie scolaire et à la direction.")).toBeVisible();
  const sami = await enter(browser, "Sami Rahme");
  await sami.goto("/vie-scolaire");
  const cours = sami.locator("li", { hasText: "5e A" }).filter({ hasText: "Remplacement demandé" });
  await expect(cours.getByText("À traiter")).toBeVisible();
  await cours.getByLabel("Traitement").selectOption("remplacement_prevu");
  await cours.getByRole("button", { name: "Enregistrer" }).click();
  await expect(cours.getByText(/Précisez le remplacement prévu/)).toBeVisible();
  await cours.getByLabel(/^Précision/).fill("M. Aziz prend la 5e A en salle 12.");
  await cours.getByRole("button", { name: "Enregistrer" }).click();
  await expect(cours.getByText(/saisi par Sami Rahme/)).toBeVisible();
  await expect(cours.getByLabel("Traitement")).toHaveValue("remplacement_prevu");
  // L'organisatrice en est informée dans l'application.
  await lea.goto("/notifications");
  await expect(lea.getByText(/M\. Aziz prend la 5e A/).first()).toBeVisible();
});

test("scénario 2 : une règle modifiée depuis l'interface ne vaut que pour les nouveaux dépôts", async ({ browser }) => {
  const nadine = await enter(browser, "Nadine Khoury");
  await nadine.goto("/parametres/circuits?type=sortie&budget=chiffre&devise=USD&ecole=299.99&familles=0");
  const preview = nadine.locator("#apercu").getByRole("status");
  await expect(preview).toContainText("Circuit par défaut");
  await nadine.goto("/parametres/circuits?type=sortie&budget=chiffre&devise=USD&ecole=300&familles=0");
  await expect(preview).toContainText("Sortie à partir de 300 USD");
  // Montant inconnu : jamais assimilé à une action gratuite.
  await nadine.goto("/parametres/circuits?type=sortie&budget=inconnu");
  await expect(preview).toContainText("Examen explicite requis");

  // Modification de la borne depuis l'interface : 300 → 500 USD.
  const rule = nadine.getByRole("listitem").filter({ hasText: "Sortie à partir de 300 USD — trois visas" }).first();
  await rule.getByText("Modifier", { exact: true }).click();
  await rule.getByLabel("À partir de (inclus)").fill("500");
  await rule.getByRole("button", { name: "Enregistrer la règle" }).click();
  await expect(nadine.getByText(/Règle enregistrée/)).toBeVisible();
  await nadine.goto("/parametres/circuits?type=sortie&budget=chiffre&devise=USD&ecole=360&familles=0");
  await expect(preview).toContainText("Circuit par défaut");

  // Le dossier déjà validé conserve son circuit à trois visas et ses décisions.
  const hala = await enter(browser, "Hala Farah");
  await hala.goto(`${dossierUrl}/validations`);
  await expect(grantedSteps(hala)).toHaveCount(3);
  await expect(hala.getByText(/Sortie à partir de 300 USD/).first()).toBeVisible();

  // L'école B conserve ses propres règles.
  const omar = await enter(browser, "Omar Fayad");
  await omar.goto("/parametres/circuits");
  await expect(omar.getByText("Toute sortie — deux visas").first()).toBeVisible();
  await expect(omar.getByText(/Sortie à partir de 300 USD/)).toHaveCount(0);
});

test("scénario 1 : inscription, refus d'accès avant approbation, puis approbation", async ({ browser }) => {
  // Demande déjà déposée par Tarek : aucun accès aux projets tant qu'elle n'est pas approuvée.
  const tarek = await connect(browser, "Tarek Salameh");
  await tarek.goto("/accueil");
  await tarek.waitForURL("**/espaces");
  await tarek.goto("/fiches");
  await tarek.waitForURL("**/espaces");
  await tarek.goto("/inscription");
  await expect(tarek.getByText("Demande en attente d'examen")).toBeVisible();

  // Une nouvelle demande saisie dans l'interface, puis complément et refus motivé.
  const paul = await connect(browser, "Paul Visiteur");
  await paul.goto("/inscription");
  await paul.getByLabel("Nom de l'établissement").fill("École des Pins");
  await paul.getByLabel("Votre fonction").fill("Enseignant");
  await paul.getByRole("button", { name: "Envoyer la demande d'inscription" }).click();
  await expect(paul.getByText("Demande en attente d'examen")).toBeVisible();

  const camille = await connect(browser, "Camille Durand");
  await camille.goto("/plateforme");
  await camille.getByRole("row", { name: /École des Pins/ }).getByRole("link", { name: "Examiner" }).click();
  await camille.getByLabel("Motif ou complément attendu").fill("Merci d'indiquer qui dirige l'établissement.");
  await camille.getByRole("button", { name: "Demander un complément" }).click();
  await expect(camille.getByText("Complément demandé.").first()).toBeVisible();
  await paul.reload();
  await paul.getByLabel("Votre réponse").fill("L'établissement n'a pas encore de direction désignée.");
  await paul.getByRole("button", { name: "Envoyer ma réponse" }).click();
  await expect(paul.getByText("Demande en attente d'examen")).toBeVisible();
  await camille.reload();
  await camille.getByLabel("Motif ou complément attendu").fill("Demande à présenter par la direction de l'établissement.");
  await camille.getByRole("button", { name: "Refuser" }).click();
  // Attendre l'enregistrement du refus avant de recharger la page du demandeur.
  await expect(camille.getByText("Demande refusée").first()).toBeVisible();
  await paul.reload();
  await expect(paul.getByText("Motif : Demande à présenter par la direction de l'établissement.")).toBeVisible();

  // Approbation de la demande de Tarek : il devient administrateur local.
  await camille.goto("/plateforme");
  await camille.getByRole("row", { name: /École du Littoral/ }).getByRole("link", { name: "Examiner" }).click();
  camille.once("dialog", (dialog) => dialog.accept());
  await camille.getByRole("button", { name: "Approuver et créer l'espace" }).click();
  await expect(camille.getByText(/Demande approuvée/).first()).toBeVisible();
  // La super-administratrice gère les établissements sans accéder à leurs dossiers.
  await camille.goto("/fiches");
  await camille.waitForURL("**/espaces");
  await camille.goto(dossierUrl);
  await camille.waitForURL("**/espaces");

  await tarek.goto("/espaces");
  await tarek.getByRole("button", { name: /dans cet espace/ }).click();
  await tarek.waitForURL("**/accueil");
  await expect(tarek.getByText("École du Littoral").first()).toBeVisible();
  await tarek.goto("/parametres/circuits");
  await expect(tarek.getByText("Circuit par défaut").first()).toBeVisible();
  await expect(tarek.getByText(/Sortie à partir de/)).toHaveCount(0);
});

test("troisième lot : bilan, médiathèque privée, communication, statistiques, archives et duplication", async ({ browser }) => {
  const ACTION = "Nettoyage du littoral et tri des déchets";
  // Image fictive d'un pixel : aucun fichier réel n'est utilisé.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

  // ── Karim retrouve l'action réalisée dans les archives et complète son bilan ─
  const karim = await enter(browser, "Karim Haddad");
  await karim.getByRole("link", { name: "Archives", exact: true }).click();
  await karim.getByLabel("Mots-clés").fill("plastiques littoral");
  await karim.getByRole("button", { name: "Rechercher" }).click();
  await expect(karim.getByText("1 dossier pour cette recherche")).toBeVisible();
  await karim.getByRole("link", { name: ACTION }).click();
  await karim.waitForURL(/\/fiches\/[0-9a-f-]{36}$/);
  const littoral = karim.url();
  await karim.getByRole("link", { name: "Bilan", exact: true }).click();
  await expect(karim.getByLabel("Nombre d'élèves ayant participé")).toHaveValue("25");
  await karim.getByLabel("Nombre d'élèves ayant participé").fill("26");
  await karim.getByRole("button", { name: "Enregistrer le bilan" }).click();
  await expect(karim.getByText("Bilan enregistré.")).toBeVisible();

  // ── Médiathèque : dépôt privé, puis déclaration explicite des droits ─────────
  await karim.getByRole("link", { name: "Communication", exact: true }).click();
  await expect(karim.getByText(/privés par défaut/)).toBeVisible();
  await karim.locator('input[type="file"][name="file"]').setInputFiles({ name: "affiche-du-releve.png", mimeType: "image/png", buffer: png });
  await karim.getByRole("button", { name: "Déposer dans la médiathèque" }).click();
  await expect(karim.getByText(/Média déposé\. Il est privé/)).toBeVisible();
  const card = karim.locator("li", { has: karim.getByRole("link", { name: "affiche-du-releve.png" }) }).first();
  await expect(card).toContainText("Privé");
  const newMedia = (await card.locator("img").getAttribute("src"))!.split("?")[0];
  const privateMedia = (await karim.locator("li", { has: karim.getByRole("link", { name: "groupe-sur-la-plage.png" }) }).first().locator("img").getAttribute("src"))!.split("?")[0];

  await card.getByText("Droits de diffusion", { exact: true }).click();
  await card.getByLabel("Site de l'établissement", { exact: true }).check();
  await card.getByLabel(/Aucun élève n'est reconnaissable/).check();
  // Sans la confirmation explicite, rien n'est autorisé.
  await card.getByRole("button", { name: "Enregistrer les droits" }).click();
  await expect(card.getByRole("alert")).toContainText("Cochez la confirmation");
  await card.getByLabel(/Je confirme avoir vérifié les droits/).check();
  await card.getByRole("button", { name: "Enregistrer les droits" }).click();
  await expect(card).toContainText("Diffusion autorisée");

  // ── Demande au service communication, avec le seul média autorisé ────────────
  const form = karim.locator("form", { has: karim.getByRole("button", { name: "Adresser la demande au service communication" }) });
  await form.getByLabel("Titre").fill("Affiche du relevé pour le site");
  await form.getByLabel("Texte proposé").fill("Les 3e A présentent le relevé des déchets ramassés sur la plage.");
  await form.getByRole("group", { name: "Canaux souhaités" }).getByLabel("Site de l'établissement", { exact: true }).check();
  await expect(form.getByRole("checkbox", { name: /groupe-sur-la-plage\.png/ })).toBeDisabled();
  await form.getByRole("checkbox", { name: /affiche-du-releve\.png/ }).check();
  await form.getByRole("button", { name: "Adresser la demande au service communication" }).click();
  await expect(karim.getByText("Demande adressée au service communication.")).toBeVisible();

  // ── Le service communication : calendrier éditorial, contrôle des droits ─────
  const jad = await enter(browser, "Jad Tabet");
  await jad.getByRole("link", { name: /^Communication \(2\)/ }).click();
  await expect(jad.getByRole("heading", { name: "Calendrier éditorial" })).toBeVisible();
  await jad.getByRole("link", { name: "Affiche du relevé pour le site" }).click();
  await expect(jad.getByText("Les 3e A présentent le relevé des déchets ramassés sur la plage.")).toBeVisible();
  await expect(jad.getByRole("link", { name: "affiche-du-releve.png" })).toBeVisible();
  await jad.getByLabel("Site de l'établissement", { exact: true }).check();
  await jad.getByRole("button", { name: "Indiquer la publication" }).click();
  await expect(jad.getByText(/Cochez le contrôle des droits/)).toBeVisible();
  await jad.getByLabel(/J'ai contrôlé les droits de diffusion/).check();
  await jad.getByRole("button", { name: "Indiquer la publication" }).click();
  await expect(jad.getByText(/Publication indiquée par Jad Tabet/)).toBeVisible();
  // Il reçoit le média autorisé, pas le média privé, ni le dossier.
  expect((await jad.request.get(newMedia)).status()).toBe(200);
  expect((await jad.request.get(privateMedia)).status()).toBe(404);
  expect((await jad.request.get(littoral, { maxRedirects: 0 })).status()).toBe(404);
  expect((await jad.request.get(`${littoral}/communication`, { maxRedirects: 0 })).status()).toBe(404);
  await jad.getByRole("link", { name: "Médiathèque", exact: true }).click();
  await expect(jad.getByRole("link", { name: "affiche-du-releve.png" })).toBeVisible();
  await expect(jad.getByText("groupe-sur-la-plage.png")).toHaveCount(0);

  // ── Statistiques : l'action à deux enseignants compte une fois ───────────────
  await karim.getByRole("link", { name: "Statistiques", exact: true }).click();
  await expect(karim.getByRole("heading", { name: "Statistiques" })).toBeVisible();
  // Filtre sur l'ODD 14, propre à cette action : le contrôle ne dépend pas des autres fiches de Karim.
  await karim.getByText(/^Filtres/).click();
  await karim.getByLabel("ODD").selectOption("14");
  await karim.getByRole("button", { name: "Appliquer les filtres" }).click();
  await karim.waitForURL(/odd=14/);
  const totals = karim.getByRole("region", { name: "Totaux" }).locator("> div");
  await expect(totals.nth(0)).toContainText("Actions proposées");
  await expect(totals.nth(0).locator("p").nth(1)).toHaveText("1");
  await expect(totals.nth(2)).toContainText("Actions réalisées");
  await expect(totals.nth(2).locator("p").nth(1)).toHaveText("1");
  // Chaque enseignant a sa ligne, le total général reste à une action.
  await expect(karim.getByRole("row", { name: "Karim Haddad 1 1 1", exact: true })).toBeVisible();
  await expect(karim.getByRole("row", { name: "Léa Martin 1 1 1", exact: true })).toBeVisible();
  const csvUrl = (await karim.getByRole("link", { name: /Exporter le détail/ }).getAttribute("href"))!;
  const csv = await karim.request.get(csvUrl);
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("text/csv");
  const csvText = (await csv.body()).toString("utf8");
  expect(csvText.split("\r\n").filter((line) => line.includes(ACTION))).toHaveLength(1);
  const reportHref = (await karim.getByRole("link", { name: /^Bilan annuel/ }).getAttribute("href"))!;
  await karim.goto(reportHref);
  await expect(karim.getByRole("heading", { name: /Bilan annuel des actions/ })).toBeVisible();
  await expect(karim.getByText(/à la charge de l'établissement/)).toBeVisible();
  const yearA = new URL(reportHref, "http://localhost").searchParams.get("annee")!;
  for (const format of ["docx", "pdf"]) {
    expect((await karim.request.get(`/api/statistiques/bilan-annuel?annee=${yearA}&format=${format}`)).status()).toBe(200);
  }

  // ── Isolation : l'école B ne retrouve rien, même par lien direct ─────────────
  const sarah = await enter(browser, "Sarah Mansour");
  const csvB = (await (await sarah.request.get("/api/statistiques/export")).body()).toString("utf8");
  expect(csvB).not.toContain("littoral");
  expect(csvB).not.toContain("Karim Haddad");
  for (const url of [newMedia, privateMedia, `${newMedia}?apercu=1`, `/api/statistiques/bilan-annuel?annee=${yearA}&format=pdf`, littoral, `${littoral}/bilan`, `${littoral}/communication`]) {
    expect((await sarah.request.get(url, { maxRedirects: 0 })).status(), `Sarah Mansour sur ${url}`).toBe(404);
  }
  await sarah.goto("/archives?q=littoral");
  await expect(sarah.getByText(/Aucun dossier clos ou archivé ne correspond/)).toBeVisible();
  await sarah.goto(`/statistiques?annee=${yearA}`);
  await expect(sarah.getByText(/Aucune fiche déposée/)).toBeVisible();

  // ── Duplication : un brouillon sans dates ni visas ───────────────────────────
  await karim.goto("/archives?q=littoral");
  karim.once("dialog", (dialog) => dialog.accept());
  await karim.getByRole("button", { name: "Dupliquer" }).click();
  await karim.waitForURL(/\/fiches\/[0-9a-f-]{36}\/fiche/);
  expect(karim.url()).not.toContain(littoral.split("/").pop()!);
  await expect(karim.locator("#f-title")).toHaveValue(`${ACTION} (copie)`);
  await rubrique(karim, /Quoi \?/).click();
  await expect(karim.locator("#f-startDate")).toHaveValue("");
  await expect(karim.locator("#f-location")).toHaveValue("Plage publique");
  await karim.goto(karim.url().replace(/\/fiche$/, "/validations"));
  await expect(karim.getByText("Visa accordé")).toHaveCount(0);

  // ── Archivage par année : réservé à l'administratrice, dossier en lecture seule ─
  const nadine = await enter(browser, "Nadine Khoury");
  await nadine.goto("/parametres/annees");
  nadine.once("dialog", (dialog) => dialog.accept());
  await nadine.getByRole("button", { name: "Archiver les dossiers clos" }).first().click();
  // La ligne de l'année se met à jour : plus rien à archiver, et l'opération reste réversible.
  await expect(nadine.getByText(/0 clos à archiver · 1 archivé/)).toBeVisible();
  await expect(nadine.getByRole("button", { name: "Désarchiver" })).toBeVisible();
  await karim.goto("/fiches?vue=toutes");
  await expect(karim.getByRole("link", { name: ACTION, exact: true })).toHaveCount(0);
  await karim.goto(littoral);
  await expect(karim.getByText("Dossier archivé")).toBeVisible();
  await karim.goto(`${littoral}/bilan`);
  await expect(karim.getByRole("button", { name: "Enregistrer le bilan" })).toHaveCount(0);
  await expect(karim.getByText("26 (prévu : 27)")).toBeVisible();
  await karim.goto("/archives?q=littoral");
  await expect(karim.getByText("Archivé", { exact: true })).toBeVisible();
});

test("import groupé de membres : liste collée, aperçu, autorisation des seules personnes cochées", async ({ browser }) => {
  const nadine = await enter(browser, "Nadine Khoury");
  await nadine.goto("/parametres/membres");
  // Sans connexion Microsoft configurée, aucun bouton d'annuaire n'est proposé.
  await expect(nadine.getByRole("link", { name: "Choisir parmi mes groupes" })).toHaveCount(0);

  await nadine
    .getByLabel(/Liste d'adresses/)
    .fill("Alice Durand <alice.durand@cedres.example>\nbruno.petit@cedres.example\nkarim.haddad@cedres.example\nligne sans adresse");
  await nadine.getByRole("button", { name: "Vérifier la liste" }).click();
  await nadine.waitForURL(/\/parametres\/membres\/import\/[0-9a-f-]{36}/);
  await expect(nadine.getByRole("heading", { name: /Liste collée — 3 personnes/ })).toBeVisible();
  await expect(nadine.getByText("1 ligne illisible a été ignorée.")).toBeVisible();
  // Karim est déjà autorisé : sa case est grisée, ses droits ne changent pas.
  await expect(nadine.getByRole("checkbox", { name: /karim\.haddad@cedres\.example/ })).toBeDisabled();

  await nadine.getByRole("checkbox", { name: /bruno\.petit@cedres\.example/ }).uncheck();
  await nadine.getByRole("button", { name: "Autoriser les personnes cochées" }).click();
  await nadine.waitForURL(/\/parametres\/membres\?importes=1&deja=0/);
  await expect(nadine.getByText("1 personne autorisée.")).toBeVisible();
  const people = nadine.locator("section", { hasText: "Personnes autorisées" }).first();
  await expect(people.getByText("alice.durand@cedres.example")).toBeVisible();
  await expect(people.getByText("bruno.petit@cedres.example")).toHaveCount(0);

  // La proposition a disparu : son adresse ne mène plus à rien.
  await nadine.goBack();
  await nadine.reload();
  await expect(nadine.getByText(/n'existe plus ou a expiré/)).toBeVisible();

  // L'école B ne voit pas la personne importée.
  const omar = await enter(browser, "Omar Fayad");
  await omar.goto("/parametres/membres");
  await expect(omar.getByText("alice.durand@cedres.example")).toHaveCount(0);
});

test("suites de la réunion : circuit vie scolaire → proviseur adjoint → service financier, événement, date à confirmer, liste de contrôle, programme", async ({ browser }) => {
  // ── L'administratrice paramètre l'événement et le circuit ───────────────────
  const nadine = await enter(browser, "Nadine Khoury");
  await nadine.goto("/parametres/ia");
  // Aucun fournisseur d'IA pendant les tests : pas de bouton d'essai, donc aucun appel externe possible.
  await expect(nadine.getByText("Non branché")).toBeVisible();
  await expect(nadine.getByRole("button", { name: "Tester la connexion" })).toHaveCount(0);

  await nadine.goto("/parametres/listes");
  const evenements = nadine.locator("section", { hasText: "Événements de l'établissement" }).first();
  await evenements.getByPlaceholder("Événement de l'établissement").fill("Semaine de la francophonie");
  await evenements.getByRole("button", { name: "Ajouter" }).click();
  await expect(evenements.getByText("Semaine de la francophonie").first()).toBeVisible();

  await nadine.goto("/parametres/circuits");
  const creation = nadine.locator("section", { hasText: "Ajouter une règle" }).first();
  await creation.getByLabel("Nom de la règle").fill("Événement — dates, proviseur adjoint, finance");
  await creation.getByLabel("Type d'action").selectOption("evenement");
  await creation.getByLabel("Responsable de l'étape 1").selectOption({ label: "Vie scolaire" });
  await creation.getByLabel("Libellé de l'étape 1").fill("Validation des dates");
  await creation.getByRole("button", { name: "Ajouter une étape" }).click();
  await creation.getByLabel("Responsable de l'étape 2").selectOption({ label: "Proviseur adjoint" });
  await creation.getByRole("button", { name: "Ajouter une étape" }).click();
  // La troisième étape est confiée à une personne nommée du service financier.
  await creation.getByLabel("Responsable de l'étape 3").selectOption({ label: "Georges Nassar" });
  await creation.getByRole("button", { name: "Créer la règle" }).click();
  await expect(nadine.getByText("Événement — dates, proviseur adjoint, finance").first()).toBeVisible();
  await expect(nadine.getByText(/Étapes : Validation des dates/).first()).toBeVisible();

  // ── L'enseignant crée sa fiche depuis la page de l'événement ────────────────
  const karim = await enter(browser, "Karim Haddad");
  await karim.getByRole("link", { name: "Événements" }).click();
  await karim.getByRole("link", { name: "Semaine de la francophonie" }).click();
  await karim.waitForURL(/\/evenements\/[0-9a-f-]{36}$/);
  const eventUrl = karim.url();
  await expect(karim.getByText(/Aucune action n'est encore rattachée/)).toBeVisible();
  await karim.getByRole("link", { name: "Nouvelle fiche action" }).click();
  await karim.getByLabel("Intitulé de l'action").fill("Lecture publique de contes");
  await expect(karim.locator("#eventId option:checked")).toHaveText("Semaine de la francophonie");
  await karim.getByRole("button", { name: "Créer le brouillon" }).click();
  await karim.waitForURL(/\/fiches\/[0-9a-f-]{36}\/fiche/);
  const url = karim.url().replace(/\/fiche(\?.*)?$/, "");

  await karim.getByRole("radio", { name: /^Action ou événement/ }).check();
  await expect(karim.locator("#f-eventId option:checked")).toHaveText("Semaine de la francophonie");
  // La date de préparation est un sélecteur de date, prérempli au jour de la création.
  await expect(karim.locator("#f-preparation")).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  await rubrique(karim, /Pourquoi/).click();
  await karim.locator("#f-objectifs").fill("Faire découvrir des contes francophones aux élèves de sixième.");
  await karim.getByLabel("S'exprimer à l'oral et à l'écrit", { exact: true }).check();
  await rubrique(karim, /Pour qui/).click();
  await karim.getByLabel("6e A", { exact: true }).check();
  await karim.locator("#f-headcount").fill("25");
  await rubrique(karim, /Quoi \?/).click();
  await karim.locator("#f-description").fill("Lecture à voix haute de contes par des élèves de quatrième.");
  await karim.locator("#f-datePending").check();
  // Les champs de date et d'horaire laissent place à la période envisagée.
  await expect(karim.locator("#f-startDate")).toHaveCount(0);
  await karim.locator("#f-datePendingNote").fill("courant mars");
  await karim.locator("#f-location").fill("CDI");
  await rubrique(karim, /Moyens/).click();
  await karim.getByLabel("Affiche", { exact: true }).check();
  await karim.getByLabel("Note d'information interne", { exact: true }).check();
  await karim.locator("#f-infoInterne").fill("Le CDI est réservé toute la matinée.");
  await rubrique(karim, /Budget/).click();
  await karim.getByLabel("Action gratuite").check();
  await rubrique(karim, /Récapitulatif/).click();
  await expect(karim.getByText("La fiche est complète.", { exact: false })).toBeVisible();
  await expect(karim.getByText(/Date à confirmer — période envisagée : courant mars/)).toBeVisible();
  await expect(karim.getByText(/validation de principe/).first()).toBeVisible();
  await saved(karim);
  await karim.getByRole("button", { name: "Déposer la fiche" }).click();
  await karim.waitForURL(/\/validations/);

  // ── Les trois visas, dans l'ordre : vie scolaire, proviseur adjoint, finance ─
  const decideHere = async (page: Page) => {
    await page.goto(`${url}/validations`);
    await expect(page.getByText(/Votre décision/)).toBeVisible();
    await page.getByRole("button", { name: "Valider", exact: true }).click();
    await expect(page.getByText(/Votre décision/)).toHaveCount(0);
  };
  const fadi = await enter(browser, "Fadi Sleiman");
  await fadi.goto(`${url}/validations`);
  // Tant que la vie scolaire n'a pas validé les dates, le proviseur adjoint ne peut pas décider.
  await expect(fadi.getByText(/Votre décision/)).toHaveCount(0);
  const sami = await enter(browser, "Sami Rahme");
  await sami.goto(url);
  await expect(sami.getByText("Date à confirmer : validation de principe")).toBeVisible();
  await decideHere(sami);
  await decideHere(fadi);
  const georges = await enter(browser, "Georges Nassar");
  await decideHere(georges);
  await karim.goto(`${url}/validations`);
  await expect(grantedSteps(karim)).toHaveCount(3);

  // ── La liste de contrôle est préparée d'office à partir de la fiche ─────────
  await karim.goto(`${url}/taches`);
  const propositions = karim.locator("#propositions");
  await expect(propositions.getByText("Propositions établies sans IA")).toBeVisible();
  for (const title of ["Fixer la date de l'action", "Faire réaliser l'affiche", "Préparer la note d'information interne"]) {
    await expect(propositions.locator(`input[name="title"][value="${title}"]`)).toHaveCount(1);
  }
  const liste = karim.locator("section", { hasText: "Liste de contrôle — tâches du projet" }).first();
  await expect(liste.getByText("Aucune tâche pour ce projet.")).toBeVisible();
  await propositions.getByRole("button", { name: /^Tout accepter/ }).click();
  await expect(propositions.getByText("Toutes les propositions ont été traitées.")).toBeVisible();
  await expect(liste.getByText("Faire réaliser l'affiche")).toBeVisible();
  await expect(liste.getByText("Fixer la date de l'action")).toBeVisible();

  // ── L'événement regroupe l'action ; son programme se rédige sans rien diffuser ─
  await karim.goto(eventUrl);
  const aDater = karim.locator("section", { hasText: "Date à confirmer" }).last();
  await expect(aDater.getByText("Lecture publique de contes")).toBeVisible();
  await expect(aDater).toContainText("courant mars");
  await karim.getByRole("button", { name: "Rédiger le programme" }).click();
  await expect(karim.getByText("Programme établi sans IA").first()).toBeVisible();
  const programme = karim.getByLabel("Programme — Semaine de la francophonie");
  await expect(programme).toHaveValue(/PROGRAMME — Semaine de la francophonie/);
  await expect(programme).toHaveValue(/Lecture publique de contes/);
  await expect(programme).not.toHaveValue(/Le CDI est réservé/);
  // Le calendrier se filtre par événement.
  await karim.goto("/accueil");
  await expect(karim.locator('select[name="evenement"] option', { hasText: "Semaine de la francophonie" })).toHaveCount(1);

  // ── L'autre école ne voit ni l'événement ni la fiche, même par lien direct ──
  const omar = await enter(browser, "Omar Fayad");
  expect((await omar.goto(eventUrl))?.status()).toBe(404);
  await omar.goto("/evenements");
  await expect(omar.getByText("Semaine de la francophonie")).toHaveCount(0);
  await omar.goto(url);
  await expect(omar.getByText("Lecture publique de contes")).toHaveCount(0);
});

test("entrée directe, suppression d'une fiche par l'administration et troisième logo", async ({ browser }) => {
  // ── Un seul établissement : l'accueil s'ouvre sans passer par le choix de l'espace ──
  const karim = await enter(browser, "Karim Haddad");
  await expect(karim.getByRole("heading", { name: "Calendrier des actions" })).toBeVisible();
  // La page « Mon accès » reste à portée de main depuis le menu.
  await karim.getByRole("link", { name: "Mon accès" }).click();
  await karim.waitForURL("**/espaces");
  await expect(karim.getByRole("button", { name: "Continuer dans cet espace" })).toBeVisible();

  // ── Une fiche créée par erreur ──────────────────────────────────────────────
  await karim.goto("/fiches/nouvelle");
  await karim.getByLabel("Intitulé de l'action").fill("Fiche créée par erreur");
  await karim.getByRole("button", { name: "Créer le brouillon" }).click();
  await karim.waitForURL(/\/fiches\/[0-9a-f-]{36}\/fiche/);
  const erreurUrl = karim.url().replace(/\/fiche(\?.*)?$/, "");

  // L'enseignant ne dispose pas de la suppression réservée à l'administration.
  await karim.goto("/parametres/fiches");
  await expect(karim.getByText("Accès réservé")).toBeVisible();
  await expect(karim.getByRole("button", { name: "Supprimer définitivement" })).toHaveCount(0);

  // ── L'administratrice la reconnaît dans la liste, sans pouvoir ouvrir le dossier ──
  const nadine = await enter(browser, "Nadine Khoury");
  expect((await nadine.request.get(erreurUrl)).status()).toBe(404);
  await nadine.goto("/parametres");
  await nadine.getByRole("link", { name: "Suppression de fiches" }).click();
  await nadine.getByLabel("Rechercher un intitulé ou un organisateur").fill("créée par erreur");
  await nadine.getByRole("button", { name: "Rechercher" }).click();
  const ligne = nadine.locator("li", { hasText: "Fiche créée par erreur" }).first();
  await expect(ligne.getByText("Karim Haddad")).toBeVisible();
  await expect(ligne.getByText("Jamais déposée")).toBeVisible();
  await ligne.getByText("Supprimer cette fiche").click();
  await ligne.getByLabel(/Motif de la suppression/).fill("Doublon saisi par erreur.");
  nadine.once("dialog", (dialog) => dialog.accept());
  await ligne.getByRole("button", { name: "Supprimer définitivement" }).click();
  await expect(nadine.getByText("Aucune fiche ne correspond à cette recherche.")).toBeVisible();
  await expect(nadine.getByText(/Supprimée le .* par Nadine Khoury\. Motif : Doublon saisi par erreur\./)).toBeVisible();

  // ── Pour l'organisateur : dossier disparu, notification avec le motif ───────
  expect((await karim.request.get(erreurUrl)).status()).toBe(404);
  await karim.goto("/fiches?vue=mes-fiches");
  await expect(karim.getByRole("link", { name: "Fiche créée par erreur" })).toHaveCount(0);
  await karim.goto("/notifications");
  await expect(karim.getByText("Fiche supprimée : Fiche créée par erreur")).toBeVisible();
  await expect(karim.getByText(/Motif : Doublon saisi par erreur\./)).toBeVisible();

  // L'école B ne voit ni la liste ni le journal de l'école A.
  const omar = await enter(browser, "Omar Fayad");
  await omar.goto("/parametres/fiches");
  await expect(omar.getByText("Fiche créée par erreur")).toHaveCount(0);
  await expect(omar.getByText("Doublon saisi par erreur.")).toHaveCount(0);

  // ── Troisième logo de l'en-tête des documents ───────────────────────────────
  await nadine.goto("/parametres");
  await nadine.locator("#logo-troisieme").setInputFiles({
    name: "label.png",
    mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"),
  });
  await nadine.getByRole("button", { name: "Enregistrer le troisième logo" }).click();
  await expect(nadine.getByRole("img", { name: "Troisième logo de l'en-tête" })).toBeVisible();
  expect((await nadine.request.get("/api/logo?emplacement=troisieme")).status()).toBe(200);
  expect((await karim.request.get("/api/logo?emplacement=troisieme")).status()).toBe(200);
  expect((await omar.request.get("/api/logo?emplacement=troisieme")).status()).toBe(404);
  // Une fiche validée s'exporte avec cet en-tête.
  for (const format of ["pdf", "docx"]) {
    const exported = await karim.request.get(`${dossierUrl.replace("/fiches/", "/api/fiches/")}/export?format=${format}`);
    expect(exported.status()).toBe(200);
  }
  await nadine.getByRole("button", { name: "Retirer le troisième logo" }).click();
  await expect(nadine.getByText("Aucun troisième logo pour le moment.")).toBeVisible();
  expect((await nadine.request.get("/api/logo?emplacement=troisieme")).status()).toBe(404);
});
