import { describe, expect, it } from "vitest";
import { pgConnection, readSslSetting } from "@/server/db-connection";

describe("chiffrement de la connexion à la base", () => {
  it("lit le réglage DATABASE_SSL", () => {
    expect(readSslSetting("require")).toBe("require");
    expect(readSslSetting(" Require ")).toBe("require");
    expect(readSslSetting("disable")).toBe("disable");
    expect(readSslSetting("")).toBe("auto");
    expect(readSslSetting(undefined)).toBe("auto");
    expect(readSslSetting("no-verify")).toBe("auto");
  });

  it("laisse une base locale sans chiffrement par défaut", () => {
    const url = "postgresql://ps_runtime:secret@localhost:5432/projets_scolaires";
    expect(pgConnection(url, "auto")).toEqual({ connectionString: url });
    expect(pgConnection(url.replace("localhost", "127.0.0.1"), "auto").ssl).toBeUndefined();
  });

  it("chiffre et vérifie le certificat dès que la base est hébergée", () => {
    const options = pgConnection("postgresql://ps_runtime:secret@ep-exemple-pooler.eu-central-1.aws.neon.tech/neondb", "auto");
    expect(options.ssl).toEqual({ rejectUnauthorized: true });
  });

  it("retire de l'URL les paramètres qui affaibliraient le chiffrement", () => {
    for (const param of ["sslmode=no-verify", "sslmode=disable", "sslmode=require&uselibpqcompat=true", "ssl=false"]) {
      const options = pgConnection(`postgresql://u:p@base.exemple.org/db?${param}&application_name=ps`, "auto");
      expect(options.ssl).toEqual({ rejectUnauthorized: true });
      const query = new URL(options.connectionString).searchParams;
      expect([...query.keys()]).toEqual(["application_name"]);
    }
  });

  it("conserve l'identifiant, le mot de passe et la base de l'URL", () => {
    const options = pgConnection("postgresql://ps_runtime:m0t%2Fde%40passe@base.exemple.org:6543/neondb?sslmode=require", "require");
    const parsed = new URL(options.connectionString);
    expect(parsed.username).toBe("ps_runtime");
    expect(decodeURIComponent(parsed.password)).toBe("m0t/de@passe");
    expect(parsed.port).toBe("6543");
    expect(parsed.pathname).toBe("/neondb");
  });

  it("impose le chiffrement en local si « require » est demandé, et le retire si « disable »", () => {
    expect(pgConnection("postgresql://u:p@localhost/db", "require").ssl).toEqual({ rejectUnauthorized: true });
    expect(pgConnection("postgresql://u:p@base.exemple.org/db?sslmode=require", "disable").ssl).toBeUndefined();
  });

  it("refuse une URL illisible sans la recopier dans le message", () => {
    expect(() => pgConnection("pas une url secret", "auto")).toThrowError("L'URL de connexion à la base est invalide.");
  });
});
