import { describe, expect, it } from "vitest";
import { nameFromEmail, parseMemberList } from "@/domain/import-membres";

describe("lecture d'une liste de personnes collée", () => {
  it("accepte une adresse par ligne et déduit un nom lisible", () => {
    const { entries, rejected } = parseMemberList("karim.haddad@cedres.example\n  LEA.MARTIN@Cedres.example  \n");
    expect(entries).toEqual([
      { email: "karim.haddad@cedres.example", displayName: "Karim Haddad" },
      { email: "lea.martin@cedres.example", displayName: "Lea Martin" },
    ]);
    expect(rejected).toEqual([]);
  });

  it("accepte « Nom <adresse> », « Nom ; adresse » et les colonnes d'un tableur", () => {
    const { entries } = parseMemberList(
      ['Rima Saad <rima.saad@cedres.example>', "Georges Nassar ; georges.nassar@cedres.example", "hala.farah@cedres.example\tHala Farah", '"Aoun, Maya" <maya.aoun@cedres.example>'].join("\n"),
    );
    expect(entries).toEqual([
      { email: "rima.saad@cedres.example", displayName: "Rima Saad" },
      { email: "georges.nassar@cedres.example", displayName: "Georges Nassar" },
      { email: "hala.farah@cedres.example", displayName: "Hala Farah" },
      { email: "maya.aoun@cedres.example", displayName: "Aoun, Maya" },
    ]);
  });

  it("découpe une ligne copiée depuis Outlook", () => {
    const { entries } = parseMemberList("Sami Rahme <sami.rahme@cedres.example>; Jad Tabet <jad.tabet@cedres.example>; fadi.sleiman@cedres.example");
    expect(entries.map((e) => e.email)).toEqual(["sami.rahme@cedres.example", "jad.tabet@cedres.example", "fadi.sleiman@cedres.example"]);
    expect(entries[0].displayName).toBe("Sami Rahme");
  });

  it("retire les doublons, ignore l'en-tête d'un tableur et compte les lignes illisibles", () => {
    const { entries, rejected } = parseMemberList("Nom;Adresse\nA <a.b@cedres.example>\na.b@CEDRES.example\npas une adresse\n@cedres.example\n");
    expect(entries).toHaveLength(1);
    expect(rejected).toEqual(["pas une adresse", "@cedres.example"]);
  });

  it("ne traite jamais le contenu comme autre chose que du texte", () => {
    const { entries } = parseMemberList('<script>alert(1)</script> x.y@cedres.example');
    expect(entries).toEqual([{ email: "x.y@cedres.example", displayName: "script alert(1) /script" }]);
  });

  it("déduit un nom à partir de l'adresse", () => {
    expect(nameFromEmail("jean-pierre.el-khoury2@cedres.example")).toBe("Jean Pierre El Khoury");
    expect(nameFromEmail("1234@cedres.example")).toBe("1234@cedres.example");
  });
});
