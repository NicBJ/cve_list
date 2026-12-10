import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Resumen } from "./resumen";

export const SEVERIDADES_FILTRO = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "NONE", "SIN"] as const;
export type SeveridadFiltro = (typeof SEVERIDADES_FILTRO)[number];

export interface Filtros {
  pagina: number;
  tamano: number;
  q?: string;
  severidades?: SeveridadFiltro[];
  anio?: number;
}

export interface ItemListado {
  id: string;
  estado: string | null;
  titulo: string | null;
  cvss: number | null;
  severidad: string | null;
  proveedor: string | null;
  producto: string | null;
  fecha_publicacion: string | null;
  fecha_actualizacion: string | null;
}

export interface Pagina {
  total: number;
  pagina: number;
  tamano: number;
  items: ItemListado[];
}

const COLUMNAS = [
  "id", "anio", "estado", "fecha_publicacion", "fecha_actualizacion", "fecha_reserva",
  "titulo", "cvss", "severidad", "proveedor", "producto",
] as const;

const FORMA_ID = /^CVE(-(\d{1,4}(-\d*)?)?)?$/i;

export type Db = ReturnType<typeof abrirDb>;

export function abrirDb(ruta: string) {
  if (ruta !== ":memory:") mkdirSync(dirname(ruta), { recursive: true });
  const db = new Database(ruta, { create: true });
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS cves (
      id TEXT PRIMARY KEY, anio INTEGER, estado TEXT,
      fecha_publicacion TEXT, fecha_actualizacion TEXT, fecha_reserva TEXT,
      titulo TEXT, cvss REAL, severidad TEXT, proveedor TEXT, producto TEXT
    );
    CREATE INDEX IF NOT EXISTS cves_orden ON cves (fecha_publicacion DESC, id DESC);
    CREATE INDEX IF NOT EXISTS cves_anio ON cves (anio);
    CREATE INDEX IF NOT EXISTS cves_sev ON cves (severidad);
    CREATE TABLE IF NOT EXISTS meta (clave TEXT PRIMARY KEY, valor TEXT);
  `);

  const upsert = db.prepare(
    `INSERT INTO cves (${COLUMNAS.join(", ")}) VALUES (${COLUMNAS.map((c) => "$" + c).join(", ")})
     ON CONFLICT(id) DO UPDATE SET ${COLUMNAS.filter((c) => c !== "id").map((c) => `${c} = excluded.${c}`).join(", ")}`,
  );
  const guardarTx = db.transaction((lote: Resumen[]) => {
    for (const r of lote) {
      upsert.run(Object.fromEntries(COLUMNAS.map((c) => ["$" + c, r[c]])) as any);
    }
  });
  const existeStmt = db.prepare("SELECT 1 FROM cves WHERE id = ?");
  const contarStmt = db.prepare("SELECT COUNT(*) AS n FROM cves");
  const metaGet = db.prepare("SELECT valor FROM meta WHERE clave = ?");
  const metaSet = db.prepare(
    "INSERT INTO meta (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor",
  );
  const metaDel = db.prepare("DELETE FROM meta WHERE clave = ?");

  return {
    sqlite: db,
    guardarLote(lote: Resumen[]) {
      if (lote.length) guardarTx(lote);
    },
    existe(id: string) {
      return existeStmt.get(id) != null;
    },
    contar() {
      return (contarStmt.get() as { n: number }).n;
    },
    getMeta(clave: string): string | null {
      return (metaGet.get(clave) as { valor: string } | null)?.valor ?? null;
    },
    setMeta(clave: string, valor: string | null) {
      if (valor == null) metaDel.run(clave);
      else metaSet.run(clave, valor);
    },
    consultar(f: Filtros): Pagina {
      const where: string[] = [];
      const params: (string | number)[] = [];
      const q = f.q?.trim();
      if (q) {
        if (FORMA_ID.test(q)) {
          // GLOB es sensible a mayúsculas y aprovecha la clave primaria; el prefijo solo trae [CVE0-9-].
          where.push("id GLOB ?");
          params.push(q.toUpperCase() + "*");
        } else {
          const patron = "%" + q.replace(/[\\%_]/g, (m) => "\\" + m) + "%";
          where.push(
            "(titulo LIKE ? ESCAPE '\\' OR proveedor LIKE ? ESCAPE '\\' OR producto LIKE ? ESCAPE '\\')",
          );
          params.push(patron, patron, patron);
        }
      }
      if (f.severidades?.length) {
        const niveles = f.severidades.filter((s) => s !== "SIN");
        const partes: string[] = [];
        if (niveles.length) {
          partes.push(`severidad IN (${niveles.map(() => "?").join(", ")})`);
          params.push(...niveles);
        }
        if (f.severidades.includes("SIN")) partes.push("severidad IS NULL");
        where.push(`(${partes.join(" OR ")})`);
      }
      if (f.anio != null) {
        where.push("anio = ?");
        params.push(f.anio);
      }
      const condicion = where.length ? `WHERE ${where.join(" AND ")}` : "";
      const total = (db.query(`SELECT COUNT(*) AS n FROM cves ${condicion}`).get(...params) as { n: number }).n;
      // En SQLite los NULL son menores que todo, así que DESC deja los sin fecha al final.
      const items = db
        .query(
          `SELECT id, estado, titulo, cvss, severidad, proveedor, producto, fecha_publicacion, fecha_actualizacion
           FROM cves ${condicion} ORDER BY fecha_publicacion DESC, id DESC LIMIT ? OFFSET ?`,
        )
        .all(...params, f.tamano, (f.pagina - 1) * f.tamano) as ItemListado[];
      return { total, pagina: f.pagina, tamano: f.tamano, items };
    },
    cerrar() {
      db.close();
    },
  };
}
