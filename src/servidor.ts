import { join, resolve, sep } from "node:path";
import { SEVERIDADES_FILTRO, type Db, type Filtros, type SeveridadFiltro } from "./db";
import type { Bus } from "./eventos";
import type { Estado } from "./estado";

export interface OpcionesServidor {
  db: Db;
  estado: Estado;
  bus: Bus;
  puerto: number;
  dirPublico?: string;
  keepAliveMs?: number;
}

const TAMANO_DEFECTO = 50;
const TAMANO_MAX = 100;

class ParametroInvalido extends Error {}

const json = (datos: unknown, status = 200) =>
  new Response(JSON.stringify(datos), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

function entero(valor: string | null, porDefecto: number) {
  if (valor == null || valor.trim() === "") return porDefecto;
  const n = Number(valor);
  return Number.isFinite(n) ? Math.trunc(n) : porDefecto;
}

export function leerFiltros(p: URLSearchParams): Filtros {
  const filtros: Filtros = {
    pagina: Math.max(1, entero(p.get("pagina"), 1)),
    tamano: Math.min(TAMANO_MAX, Math.max(1, entero(p.get("tamano"), TAMANO_DEFECTO))),
  };
  const q = p.get("q")?.trim();
  if (q) filtros.q = q;
  const sev = p.get("severidad");
  if (sev) {
    const valores = sev.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
    const invalidos = valores.filter((v) => !SEVERIDADES_FILTRO.includes(v as SeveridadFiltro));
    if (invalidos.length) throw new ParametroInvalido(`severidad inválida: ${invalidos.join(", ")}`);
    if (valores.length) filtros.severidades = [...new Set(valores)] as SeveridadFiltro[];
  }
  const anio = p.get("anio");
  if (anio) {
    if (!/^\d{4}$/.test(anio.trim())) throw new ParametroInvalido(`anio inválido: ${anio}`);
    filtros.anio = Number(anio);
  }
  return filtros;
}

export function crearServidor(op: OpcionesServidor) {
  const publico = resolve(op.dirPublico ?? join(import.meta.dir, "..", "public"));
  const keepAliveMs = op.keepAliveMs ?? 25_000;
  const codificador = new TextEncoder();

  function eventos(req: Request) {
    let cerrar = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let cerrado = false;
        const escribir = (texto: string) => {
          if (cerrado) return;
          try {
            controller.enqueue(codificador.encode(texto));
          } catch {
            cerrar();
          }
        };
        const enviar = (evento: string, datos: unknown) =>
          escribir(`event: ${evento}\ndata: ${JSON.stringify(datos)}\n\n`);
        enviar("estado", op.estado.leer());
        const desuscribir = op.bus.suscribir(enviar);
        const ping = setInterval(() => escribir(": ping\n\n"), keepAliveMs);
        cerrar = () => {
          if (cerrado) return;
          cerrado = true;
          desuscribir();
          clearInterval(ping);
        };
        req.signal.addEventListener("abort", cerrar);
      },
      cancel() {
        cerrar();
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store",
        Connection: "keep-alive",
      },
    });
  }

  async function estatico(ruta: string) {
    const relativa = ruta === "/" ? "index.html" : decodeURIComponent(ruta).replace(/^\/+/, "");
    const archivo = resolve(publico, relativa);
    if (!archivo.startsWith(publico + sep)) return null;
    const f = Bun.file(archivo);
    return (await f.exists()) ? new Response(f) : null;
  }

  return Bun.serve({
    port: op.puerto,
    async fetch(req, server) {
      const url = new URL(req.url);
      if (req.method !== "GET" && req.method !== "HEAD") return new Response("Método no permitido", { status: 405 });
      try {
        switch (url.pathname) {
          case "/api/cves":
            return json(op.db.consultar(leerFiltros(url.searchParams)));
          case "/api/estado":
            return json(op.estado.leer());
          case "/api/eventos":
            // Sin esto Bun corta la conexión SSE tras 10 s sin tráfico, antes del keep-alive.
            server.timeout(req, 0);
            return eventos(req);
        }
        if (url.pathname.startsWith("/api/")) return json({ error: "no existe" }, 404);
        return (await estatico(url.pathname)) ?? new Response("No encontrado", { status: 404 });
      } catch (err) {
        if (err instanceof ParametroInvalido) return json({ error: err.message }, 400);
        console.error(err);
        return json({ error: "error interno" }, 500);
      }
    },
  });
}
