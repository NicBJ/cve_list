import type { Db } from "./db";
import type { Bus } from "./eventos";
import type { Estado } from "./estado";
import { META_CURSOR } from "./linea-base";
import { extraerResumen, type Resumen } from "./resumen";

export interface OpcionesDelta {
  db: Db;
  estado: Estado;
  bus: Bus;
  urlDeltaLog: string;
  concurrencia: number;
  fetch?: typeof fetch;
  log?: (mensaje: string) => void;
}

interface Cambio {
  cveId: string;
  githubLink?: string;
}

interface EntradaDelta {
  fetchTime: string;
  new?: Cambio[];
  updated?: Cambio[];
}

export interface ResultadoDelta {
  aplicados: { id: string; nuevo: boolean }[];
  fallas: string[];
  cursor: string | null;
}

const enlacePorDefecto = (id: string) => {
  const [, anio, numero] = id.split("-");
  const grupo = numero.length > 3 ? numero.slice(0, -3) + "xxx" : "0xxx";
  return `https://raw.githubusercontent.com/CVEProject/cvelistV5/main/cves/${anio}/${grupo}/${id}.json`;
};

export function crearSincronizadorDelta(op: OpcionesDelta) {
  const f = op.fetch ?? globalThis.fetch;
  const log = op.log ?? ((m: string) => console.log(m));
  let corriendo = false;

  async function ejecutar(): Promise<ResultadoDelta> {
    const { db, estado, bus } = op;
    const cursor = db.getMeta(META_CURSOR);
    const desde = cursor ? Date.parse(cursor) : 0;

    const res = await f(op.urlDeltaLog, { headers: { "User-Agent": "cve-list-local" } });
    if (!res.ok) throw new Error(`deltaLog: HTTP ${res.status}`);
    const entradas = (await res.json()) as EntradaDelta[];
    if (!Array.isArray(entradas)) throw new Error("deltaLog: formato inesperado");

    const tiempos = entradas.map((e) => Date.parse(e.fetchTime)).filter(Number.isFinite);
    if (cursor && tiempos.length && Math.min(...tiempos) > desde) {
      log(
        `Advertencia: el deltaLog empieza después del cursor (${cursor}); pueden faltar cambios. ` +
          "Borra data/ y reinicia para recargar la línea base.",
      );
    }

    const pendientes = entradas.filter((e) => Date.parse(e.fetchTime) > desde);
    const enlaces = new Map<string, string>();
    for (const e of pendientes) {
      for (const c of [...(e.new ?? []), ...(e.updated ?? [])]) {
        if (c?.cveId && !enlaces.has(c.cveId)) enlaces.set(c.cveId, c.githubLink || enlacePorDefecto(c.cveId));
      }
    }

    const resumenes: Resumen[] = [];
    const fallas: string[] = [];
    const cola = [...enlaces.entries()];
    const trabajador = async () => {
      for (let par = cola.shift(); par; par = cola.shift()) {
        const [id, url] = par;
        try {
          const r = await f(url, { headers: { "User-Agent": "cve-list-local" } });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          resumenes.push(extraerResumen(await r.json()));
        } catch (err) {
          fallas.push(id);
          log(`Delta: no se pudo descargar ${id}: ${(err as Error).message}`);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, op.concurrencia) }, trabajador));

    const aplicados = resumenes.map((r) => ({ id: r.id, nuevo: !db.existe(r.id) }));
    db.guardarLote(resumenes);
    if (aplicados.length) {
      bus.emitir("cves", { items: aplicados });
      log(`Delta: ${aplicados.filter((a) => a.nuevo).length} nuevos, ${aplicados.filter((a) => !a.nuevo).length} actualizados.`);
    }

    let nuevoCursor = cursor;
    if (fallas.length === 0) {
      const maximo = Math.max(desde, ...pendientes.map((e) => Date.parse(e.fetchTime)).filter(Number.isFinite));
      if (pendientes.length) nuevoCursor = new Date(maximo).toISOString();
      db.setMeta(META_CURSOR, nuevoCursor);
      if (estado.fase !== "al-dia") estado.fijarFase("al-dia");
      estado.marcarSincronizado();
    } else if (aplicados.length) {
      estado.emitir();
    }
    return { aplicados, fallas, cursor: nuevoCursor };
  }

  /** Corre un ciclo; devuelve null si ya había uno en curso o si el ciclo falló. */
  return async function ciclo(): Promise<ResultadoDelta | null> {
    if (corriendo) return null;
    corriendo = true;
    try {
      return await ejecutar();
    } catch (err) {
      log(`Delta falló: ${(err as Error).message}`);
      return null;
    } finally {
      corriendo = false;
    }
  };
}
