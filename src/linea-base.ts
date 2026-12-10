import yauzl from "yauzl";
import { mkdirSync, rmSync, createWriteStream } from "node:fs";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";
import type { Db } from "./db";
import type { Estado } from "./estado";
import { extraerResumen, type Resumen } from "./resumen";

export const META_LINEA_BASE = "linea_base_completa";
export const META_CURSOR = "cursor_delta";

const NOMBRE_ASSET = "_all_CVEs_at_midnight";
const ENTRADA_CVE = /(^|\/)CVE-\d{4}-\d+\.json$/;

export interface OpcionesLineaBase {
  db: Db;
  estado: Estado;
  dataDir: string;
  urlRelease: string;
  tamanoLote: number;
  fetch?: typeof fetch;
  log?: (mensaje: string) => void;
}

interface Asset {
  name: string;
  browser_download_url: string;
}

const CABECERAS = { "User-Agent": "cve-list-local", Accept: "application/vnd.github+json" };

async function descubrirAsset(f: typeof fetch, url: string) {
  const res = await f(url, { headers: CABECERAS });
  if (!res.ok) throw new Error(`release: HTTP ${res.status}`);
  const release = (await res.json()) as { assets?: Asset[]; published_at?: string };
  const asset = release.assets?.find((a) => a.name.includes(NOMBRE_ASSET));
  if (!asset) throw new Error(`la última release no trae un asset «${NOMBRE_ASSET}»`);
  const fecha = /^(\d{4}-\d{2}-\d{2})/.exec(asset.name)?.[1] ?? release.published_at?.slice(0, 10);
  if (!fecha) throw new Error(`no se pudo deducir la fecha del asset ${asset.name}`);
  return { asset, cursor: new Date(`${fecha}T00:00:00.000Z`).toISOString() };
}

async function descargar(f: typeof fetch, url: string, destino: string) {
  const res = await f(url, { headers: { "User-Agent": CABECERAS["User-Agent"] } });
  if (!res.ok || !res.body) throw new Error(`descarga del asset: HTTP ${res.status}`);
  // Se escribe trozo a trozo para no retener en RAM un asset de cientos de MB.
  const escritor = Bun.file(destino).writer();
  try {
    for await (const trozo of res.body) await escritor.write(trozo);
  } finally {
    await escritor.end();
  }
}

type Zip = yauzl.ZipFile;

const abrirZip = (ruta: string) =>
  new Promise<Zip>((ok, mal) =>
    yauzl.open(ruta, { lazyEntries: true, autoClose: true }, (e, z) => (e || !z ? mal(e) : ok(z))),
  );

const abrirEntrada = (zip: Zip, entrada: yauzl.Entry) =>
  new Promise<Readable>((ok, mal) => zip.openReadStream(entrada, (e, s) => (e || !s ? mal(e) : ok(s))));

/** Recorre las entradas de a una; `visitar` puede devolver false para cortar el recorrido. */
async function recorrerZip(
  ruta: string,
  visitar: (entrada: yauzl.Entry, zip: Zip) => Promise<boolean | void>,
): Promise<number> {
  const zip = await abrirZip(ruta);
  const total = zip.entryCount;
  await new Promise<void>((ok, mal) => {
    zip.on("error", mal);
    zip.on("end", ok);
    zip.on("entry", (entrada: yauzl.Entry) => {
      visitar(entrada, zip).then(
        (seguir) => {
          if (seguir === false) {
            zip.close();
            ok();
          } else zip.readEntry();
        },
        (e) => {
          zip.close();
          mal(e);
        },
      );
    });
    zip.readEntry();
  });
  return total;
}

async function leerTexto(stream: Readable) {
  const partes: Buffer[] = [];
  for await (const parte of stream) partes.push(parte as Buffer);
  return Buffer.concat(partes).toString("utf8");
}

/** Si el zip no trae JSON de CVE pero sí un .zip, lo extrae a disco y devuelve su ruta. */
async function resolverZipConCves(externo: string, interno: string): Promise<string> {
  let tieneCves = false;
  let zipInterno: string | null = null;
  await recorrerZip(externo, async (e) => {
    if (ENTRADA_CVE.test(e.fileName)) {
      tieneCves = true;
      return false;
    }
    if (!zipInterno && e.fileName.toLowerCase().endsWith(".zip")) zipInterno = e.fileName;
  });
  if (tieneCves || !zipInterno) return externo;
  await recorrerZip(externo, async (e, zip) => {
    if (e.fileName !== zipInterno) return;
    await pipeline(await abrirEntrada(zip, e), createWriteStream(interno));
    return false;
  });
  return interno;
}

/** Carga la línea base si falta. Devuelve true si la base queda completa. */
export async function cargarLineaBase(op: OpcionesLineaBase): Promise<boolean> {
  const { db, estado } = op;
  if (db.getMeta(META_LINEA_BASE) === "1") return true;
  const f = op.fetch ?? globalThis.fetch;
  const log = op.log ?? ((m: string) => console.log(m));
  const tmp = join(op.dataDir, "tmp");

  try {
    estado.fijarProgreso(0, 0);
    const { asset, cursor } = await descubrirAsset(f, op.urlRelease);
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp, { recursive: true });

    log(`Línea base: descargando ${asset.name}…`);
    const externo = join(tmp, "externo.zip");
    await descargar(f, asset.browser_download_url, externo);

    const ruta = await resolverZipConCves(externo, join(tmp, "interno.zip"));
    if (ruta !== externo) rmSync(externo, { force: true });

    let total = 0;
    let procesados = 0;
    let guardados = 0;
    let lote: Resumen[] = [];
    let ultimoLog = 0;
    const informar = () => {
      estado.fijarProgreso(procesados, total);
      const ahora = Date.now();
      if (ahora - ultimoLog > 10_000 || procesados === total) {
        ultimoLog = ahora;
        const pct = total ? Math.floor((procesados / total) * 100) : 0;
        log(`Línea base: ${procesados}/${total} entradas (${pct} %)`);
      }
    };
    const vaciar = () => {
      db.guardarLote(lote);
      guardados += lote.length;
      lote = [];
      informar();
    };

    const zip = await abrirZip(ruta);
    total = zip.entryCount;
    zip.close();
    informar();

    await recorrerZip(ruta, async (e, z) => {
      procesados++;
      if (ENTRADA_CVE.test(e.fileName)) {
        try {
          lote.push(extraerResumen(JSON.parse(await leerTexto(await abrirEntrada(z, e)))));
        } catch (err) {
          log(`Línea base: se salta ${e.fileName}: ${(err as Error).message}`);
        }
      }
      if (lote.length >= op.tamanoLote) vaciar();
    });
    vaciar();

    db.setMeta(META_CURSOR, cursor);
    db.setMeta(META_LINEA_BASE, "1");
    log(`Línea base completa: ${guardados} CVEs guardados (cursor ${cursor}).`);
    estado.fijarFase("al-dia");
    return true;
  } catch (err) {
    const mensaje = (err as Error).message ?? String(err);
    log(`Línea base falló: ${mensaje}. Se reintentará en el próximo ciclo.`);
    estado.fijarFase("error", mensaje);
    return false;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
