import type { Bus } from "./eventos";
import type { Db } from "./db";

export type Fase = "linea-base" | "al-dia" | "error";

export interface EstadoPublico {
  total: number;
  ultimaSincronizacion: string | null;
  fase: Fase;
  progreso: { procesados: number; total: number } | null;
  error?: string;
}

export const META_ULTIMA_SYNC = "ultima_sincronizacion";

export function crearEstado(db: Db, bus: Bus) {
  let fase: Fase = "al-dia";
  let progreso: EstadoPublico["progreso"] = null;
  let error: string | undefined;

  const estado = {
    leer(): EstadoPublico {
      const e: EstadoPublico = {
        total: db.contar(),
        ultimaSincronizacion: db.getMeta(META_ULTIMA_SYNC),
        fase,
        progreso: fase === "linea-base" ? progreso : null,
      };
      if (fase === "error" && error) e.error = error;
      return e;
    },
    emitir() {
      bus.emitir("estado", estado.leer());
    },
    fijarFase(nueva: Fase, mensajeError?: string) {
      fase = nueva;
      error = nueva === "error" ? mensajeError : undefined;
      if (nueva !== "linea-base") progreso = null;
      estado.emitir();
    },
    fijarProgreso(procesados: number, total: number) {
      fase = "linea-base";
      progreso = { procesados, total };
      estado.emitir();
    },
    marcarSincronizado(fecha = new Date()) {
      db.setMeta(META_ULTIMA_SYNC, fecha.toISOString());
      estado.emitir();
    },
    get fase() {
      return fase;
    },
  };
  return estado;
}

export type Estado = ReturnType<typeof crearEstado>;
