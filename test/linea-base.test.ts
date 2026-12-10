import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import yazl from "yazl";
import { cargarLineaBase, META_CURSOR, META_LINEA_BASE } from "../src/linea-base";
import { entorno, fetchFalso, registro } from "./ayuda";

const URL_RELEASE = "https://api.test/releases/latest";
const URL_ASSET = "https://descargas.test/2026-01-01_all_CVEs_at_midnight.zip.zip";

const carpetas: string[] = [];
afterEach(() => {
  for (const c of carpetas.splice(0)) rmSync(c, { recursive: true, force: true });
});

function carpetaTemporal() {
  const c = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "cve-list-test-"));
  carpetas.push(c);
  return c;
}

function armarZip(entradas: Record<string, string | Buffer>): Promise<Buffer> {
  const zip = new yazl.ZipFile();
  for (const [nombre, contenido] of Object.entries(entradas)) {
    zip.addBuffer(Buffer.isBuffer(contenido) ? contenido : Buffer.from(contenido), nombre);
  }
  zip.end();
  return new Promise((ok, mal) => {
    const partes: Buffer[] = [];
    zip.outputStream.on("data", (p: Buffer) => partes.push(p));
    zip.outputStream.on("end", () => ok(Buffer.concat(partes)));
    zip.outputStream.on("error", mal);
  });
}

async function zipAnidado(entradas: Record<string, string>) {
  const interno = await armarZip(entradas);
  return armarZip({ "cves.zip": interno });
}

function fetchConRelease(zip: Buffer) {
  return fetchFalso({
    [URL_RELEASE]: () =>
      Response.json({
        tag_name: "cve_2026-01-01_0000Z",
        assets: [
          { name: "2026-01-01_delta_CVEs_at_0000Z.zip", browser_download_url: "https://descargas.test/delta.zip" },
          { name: "2026-01-01_all_CVEs_at_midnight.zip.zip", browser_download_url: URL_ASSET },
        ],
      }),
    [URL_ASSET]: () => new Response(new Uint8Array(zip)),
  });
}

const tres = {
  "cves/2024/0xxx/CVE-2024-0001.json": JSON.stringify(registro("CVE-2024-0001", "uno")),
  "cves/2025/1xxx/CVE-2025-1002.json": JSON.stringify(registro("CVE-2025-1002", "dos")),
  "cves/2026/0xxx/CVE-2026-0003.json": JSON.stringify(registro("CVE-2026-0003", "tres")),
};

describe("Carga de la línea base desde la última release", () => {
  test("Carga desde un zip anidado", async () => {
    const { db, estado } = entorno();
    const dataDir = carpetaTemporal();
    const zip = await zipAnidado({ ...tres, "cves/deltaLog.json": "[]", "cves/recent_activities.json": "[]" });
    const { fetch } = fetchConRelease(zip);

    const ok = await cargarLineaBase({ db, estado, dataDir, urlRelease: URL_RELEASE, tamanoLote: 2, fetch, log: () => {} });

    expect(ok).toBe(true);
    expect(db.contar()).toBe(3);
    expect(db.getMeta(META_LINEA_BASE)).toBe("1");
    expect(db.getMeta(META_CURSOR)).toBe("2026-01-01T00:00:00.000Z");
    expect(existsSync(join(dataDir, "tmp"))).toBe(false);
  });

  test("Entrada corrupta no aborta la carga", async () => {
    const { db, estado } = entorno();
    const zip = await zipAnidado({ ...tres, "cves/2024/0xxx/CVE-2024-0009.json": "{ esto no es json" });
    const { fetch } = fetchConRelease(zip);
    const mensajes: string[] = [];

    const ok = await cargarLineaBase({
      db, estado, dataDir: carpetaTemporal(), urlRelease: URL_RELEASE, tamanoLote: 100, fetch,
      log: (m) => mensajes.push(m),
    });

    expect(ok).toBe(true);
    expect(db.contar()).toBe(3);
    expect(db.getMeta(META_LINEA_BASE)).toBe("1");
    expect(mensajes.some((m) => m.includes("CVE-2024-0009.json"))).toBe(true);
  });

  test("Avance de la carga", async () => {
    const { db, estado, eventos } = entorno();
    const zip = await zipAnidado(tres);
    const { fetch } = fetchConRelease(zip);

    await cargarLineaBase({ db, estado, dataDir: carpetaTemporal(), urlRelease: URL_RELEASE, tamanoLote: 1, fetch, log: () => {} });

    const estados = eventos.filter((e) => e.evento === "estado").map((e) => e.datos);
    const conAvance = estados.filter((e) => e.fase === "linea-base" && e.progreso?.total === 3);
    expect(conAvance.length).toBeGreaterThan(1);
    expect(conAvance.map((e) => e.progreso.procesados)).toContain(3);
    expect(estados.at(-1).fase).toBe("al-dia");
    expect(estados.at(-1).progreso).toBeNull();
  });

  test("Base existente no recarga", async () => {
    const { db, estado } = entorno();
    db.setMeta(META_LINEA_BASE, "1");
    const { fetch, pedidas } = fetchConRelease(Buffer.alloc(0));

    const ok = await cargarLineaBase({ db, estado, dataDir: carpetaTemporal(), urlRelease: URL_RELEASE, tamanoLote: 10, fetch });

    expect(ok).toBe(true);
    expect(pedidas).toEqual([]);
  });

  test("Zip sin anidar también se carga", async () => {
    const { db, estado } = entorno();
    const { fetch } = fetchConRelease(await armarZip(tres));
    await cargarLineaBase({ db, estado, dataDir: carpetaTemporal(), urlRelease: URL_RELEASE, tamanoLote: 10, fetch, log: () => {} });
    expect(db.contar()).toBe(3);
  });

  test("Falla de descarga deja fase error y no marca la línea base", async () => {
    const { db, estado } = entorno();
    const dataDir = carpetaTemporal();
    const { fetch } = fetchFalso({
      [URL_RELEASE]: () =>
        Response.json({ assets: [{ name: "2026-01-01_all_CVEs_at_midnight.zip.zip", browser_download_url: URL_ASSET }] }),
      [URL_ASSET]: () => new Response("caído", { status: 503 }),
    });

    const ok = await cargarLineaBase({ db, estado, dataDir, urlRelease: URL_RELEASE, tamanoLote: 10, fetch, log: () => {} });

    expect(ok).toBe(false);
    expect(estado.leer().fase).toBe("error");
    expect(estado.leer().error).toContain("503");
    expect(db.getMeta(META_LINEA_BASE)).toBeNull();
    expect(existsSync(join(dataDir, "tmp"))).toBe(false);
  });
});
