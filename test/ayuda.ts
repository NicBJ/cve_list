import { abrirDb } from "../src/db";
import { crearEstado } from "../src/estado";
import { crearBus } from "../src/eventos";
import { extraerResumen, type Resumen } from "../src/resumen";

export const fixture = async (nombre: string) =>
  JSON.parse(await Bun.file(`${import.meta.dir}/fixtures/${nombre}.json`).text());

export function entorno() {
  const db = abrirDb(":memory:");
  const bus = crearBus();
  const estado = crearEstado(db, bus);
  const eventos: { evento: string; datos: any }[] = [];
  bus.suscribir((evento, datos) => eventos.push({ evento, datos }));
  return { db, bus, estado, eventos };
}

export function resumen(parcial: Partial<Resumen> & { id: string }): Resumen {
  return {
    anio: Number(parcial.id.split("-")[1]),
    estado: "PUBLISHED",
    fecha_publicacion: null,
    fecha_actualizacion: null,
    fecha_reserva: null,
    titulo: null,
    cvss: null,
    severidad: null,
    proveedor: null,
    producto: null,
    ...parcial,
  };
}

/** Registro CVE 5.x mínimo para respuestas mockeadas. */
export function registro(id: string, titulo: string) {
  return {
    dataType: "CVE_RECORD",
    dataVersion: "5.1",
    cveMetadata: { cveId: id, state: "PUBLISHED", datePublished: "2026-01-01T00:00:00.000Z" },
    containers: { cna: { title: titulo, descriptions: [{ lang: "en", value: titulo }] } },
  };
}

/** fetch falso que responde según la URL; registra las URLs pedidas. */
export function fetchFalso(rutas: Record<string, () => Response | Promise<Response>>) {
  const pedidas: string[] = [];
  const f = (async (entrada: RequestInfo | URL) => {
    const url = String(entrada instanceof Request ? entrada.url : entrada);
    pedidas.push(url);
    const r = rutas[url];
    return r ? r() : new Response("no encontrado", { status: 404 });
  }) as typeof fetch;
  return { fetch: f, pedidas };
}

export { extraerResumen };
