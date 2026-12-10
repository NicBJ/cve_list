export type Severidad = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "NONE";

export interface Resumen {
  id: string;
  anio: number | null;
  estado: string | null;
  fecha_publicacion: string | null;
  fecha_actualizacion: string | null;
  fecha_reserva: string | null;
  titulo: string | null;
  cvss: number | null;
  severidad: Severidad | null;
  proveedor: string | null;
  producto: string | null;
}

const VERSIONES = ["cvssV4_0", "cvssV3_1", "cvssV3_0", "cvssV2_0"] as const;
const SEVERIDADES = new Set(["CRITICAL", "HIGH", "MEDIUM", "LOW", "NONE"]);

type Json = any;

const texto = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;

function primeraDescripcion(lista: Json): string | null {
  if (!Array.isArray(lista) || lista.length === 0) return null;
  const en = lista.find((d) => typeof d?.lang === "string" && d.lang.toLowerCase().startsWith("en"));
  return texto(en?.value) ?? texto(lista.find((d) => texto(d?.value))?.value);
}

function mejorMetrica(metricas: Json): { version: string; datos: Json } | null {
  if (!Array.isArray(metricas)) return null;
  for (const version of VERSIONES) {
    const m = metricas.find((x) => x && typeof x[version]?.baseScore === "number");
    if (m) return { version, datos: m[version] };
  }
  return null;
}

function severidadDe(version: string, datos: Json): Severidad | null {
  const s = typeof datos.baseSeverity === "string" ? datos.baseSeverity.toUpperCase() : null;
  if (s && SEVERIDADES.has(s)) return s as Severidad;
  if (version === "cvssV2_0") {
    const p = datos.baseScore as number;
    return p >= 7 ? "HIGH" : p >= 4 ? "MEDIUM" : "LOW";
  }
  return null;
}

export function extraerResumen(json: Json): Resumen {
  const meta = json?.cveMetadata;
  const id = texto(meta?.cveId);
  if (!id) throw new Error("registro sin cveMetadata.cveId");
  const cna = json?.containers?.cna ?? {};
  const adp: Json[] = Array.isArray(json?.containers?.adp) ? json.containers.adp : [];

  const titulo =
    texto(cna.title) ?? primeraDescripcion(cna.descriptions) ?? primeraDescripcion(cna.rejectedReasons);

  let metrica = mejorMetrica(cna.metrics);
  if (!metrica) {
    for (const a of adp) {
      metrica = mejorMetrica(a?.metrics);
      if (metrica) break;
    }
  }

  const afectado = Array.isArray(cna.affected) ? cna.affected[0] : undefined;
  const anio = Number(id.split("-")[1]);

  return {
    id,
    anio: Number.isInteger(anio) ? anio : null,
    estado: texto(meta.state),
    fecha_publicacion: texto(meta.datePublished),
    fecha_actualizacion: texto(meta.dateUpdated),
    fecha_reserva: texto(meta.dateReserved),
    titulo,
    cvss: metrica ? metrica.datos.baseScore : null,
    severidad: metrica ? severidadDe(metrica.version, metrica.datos) : null,
    proveedor: texto(afectado?.vendor),
    producto: texto(afectado?.product),
  };
}
