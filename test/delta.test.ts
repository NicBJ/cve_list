import { describe, expect, test } from "bun:test";
import { crearSincronizadorDelta } from "../src/delta";
import { META_CURSOR } from "../src/linea-base";
import { META_ULTIMA_SYNC } from "../src/estado";
import { entorno, fetchFalso, registro, resumen } from "./ayuda";

const URL_DELTA = "https://raw.test/cves/deltaLog.json";
const CURSOR = "2026-01-01T00:00:00.000Z";
const enlace = (id: string) => `https://raw.test/cves/${id}.json`;
const cambio = (id: string) => ({ cveId: id, githubLink: enlace(id), dateUpdated: "2026-01-01T10:00:00.000Z" });

function preparar(deltaLog: unknown, registros: Record<string, () => Response>) {
  const ent = entorno();
  ent.db.setMeta(META_CURSOR, CURSOR);
  const { fetch, pedidas } = fetchFalso({ [URL_DELTA]: () => Response.json(deltaLog), ...registros });
  const ciclo = crearSincronizadorDelta({
    db: ent.db, estado: ent.estado, bus: ent.bus, urlDeltaLog: URL_DELTA, concurrencia: 8, fetch, log: () => {},
  });
  return { ...ent, ciclo, pedidas };
}

describe("Sincronización incremental con deltaLog", () => {
  test("Aplica nuevos y actualizados", async () => {
    const t = preparar(
      [
        { fetchTime: "2026-01-01T10:05:00.000Z", numberOfChanges: 2, new: [cambio("CVE-2026-0001")], updated: [cambio("CVE-2025-0002")], error: [] },
        { fetchTime: "2025-12-31T23:00:00.000Z", numberOfChanges: 1, new: [cambio("CVE-2025-9999")], updated: [], error: [] },
      ],
      {
        [enlace("CVE-2026-0001")]: () => Response.json(registro("CVE-2026-0001", "nuevo")),
        [enlace("CVE-2025-0002")]: () => Response.json(registro("CVE-2025-0002", "actualizado")),
      },
    );
    t.db.guardarLote([resumen({ id: "CVE-2025-0002", titulo: "viejo" })]);

    const r = await t.ciclo();

    expect(t.db.contar()).toBe(2);
    expect(t.db.consultar({ pagina: 1, tamano: 10, q: "CVE-2025-0002" }).items[0].titulo).toBe("actualizado");
    const ev = t.eventos.find((e) => e.evento === "cves");
    expect(ev?.datos.items).toEqual(
      expect.arrayContaining([{ id: "CVE-2026-0001", nuevo: true }, { id: "CVE-2025-0002", nuevo: false }]),
    );
    expect(t.db.getMeta(META_CURSOR)).toBe("2026-01-01T10:05:00.000Z");
    expect(t.db.getMeta(META_ULTIMA_SYNC)).not.toBeNull();
    expect(t.pedidas).not.toContain(enlace("CVE-2025-9999"));
    expect(r?.fallas).toEqual([]);
  });

  test("Ignora entradas anteriores al cursor", async () => {
    const t = preparar(
      [
        { fetchTime: CURSOR, new: [cambio("CVE-2026-0001")], updated: [] },
        { fetchTime: "2025-12-31T23:00:00.000Z", new: [], updated: [cambio("CVE-2025-0002")] },
      ],
      {},
    );

    await t.ciclo();

    expect(t.pedidas).toEqual([URL_DELTA]);
    expect(t.eventos.some((e) => e.evento === "cves")).toBe(false);
    expect(t.db.getMeta(META_CURSOR)).toBe(CURSOR);
  });

  test("Falla de descarga conserva el cursor", async () => {
    const t = preparar(
      [{ fetchTime: "2026-01-01T10:05:00.000Z", new: [cambio("CVE-2026-0001"), cambio("CVE-2026-0002")], updated: [] }],
      {
        [enlace("CVE-2026-0001")]: () => Response.json(registro("CVE-2026-0001", "ok")),
        [enlace("CVE-2026-0002")]: () => new Response("error", { status: 500 }),
      },
    );
    t.db.setMeta(META_ULTIMA_SYNC, "2025-12-31T00:00:00.000Z");

    const r = await t.ciclo();

    expect(t.db.existe("CVE-2026-0001")).toBe(true);
    expect(t.db.existe("CVE-2026-0002")).toBe(false);
    expect(r?.fallas).toEqual(["CVE-2026-0002"]);
    expect(t.db.getMeta(META_CURSOR)).toBe(CURSOR);
    expect(t.db.getMeta(META_ULTIMA_SYNC)).toBe("2025-12-31T00:00:00.000Z");
  });

  test("Ids repetidos se descargan una vez", async () => {
    const t = preparar(
      [
        { fetchTime: "2026-01-01T10:10:00.000Z", new: [], updated: [cambio("CVE-2026-0001")] },
        { fetchTime: "2026-01-01T10:05:00.000Z", new: [cambio("CVE-2026-0001")], updated: [] },
      ],
      { [enlace("CVE-2026-0001")]: () => Response.json(registro("CVE-2026-0001", "uno")) },
    );
    await t.ciclo();
    expect(t.pedidas.filter((u) => u === enlace("CVE-2026-0001")).length).toBe(1);
    expect(t.db.getMeta(META_CURSOR)).toBe("2026-01-01T10:10:00.000Z");
  });

  test("Un ciclo no empieza si el anterior sigue corriendo", async () => {
    let soltar = () => {};
    const ent = entorno();
    const { fetch } = fetchFalso({
      [URL_DELTA]: () => new Promise<Response>((ok) => (soltar = () => ok(Response.json([])))),
    });
    const ciclo = crearSincronizadorDelta({
      db: ent.db, estado: ent.estado, bus: ent.bus, urlDeltaLog: URL_DELTA, concurrencia: 8, fetch, log: () => {},
    });
    const primero = ciclo();
    await Bun.sleep(0);
    expect(await ciclo()).toBeNull();
    soltar();
    expect(await primero).not.toBeNull();
  });
});
