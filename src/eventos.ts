export type Oyente = (evento: string, datos: unknown) => void;

export function crearBus() {
  const oyentes = new Set<Oyente>();
  return {
    suscribir(oyente: Oyente) {
      oyentes.add(oyente);
      return () => oyentes.delete(oyente);
    },
    emitir(evento: string, datos: unknown) {
      for (const o of oyentes) {
        try {
          o(evento, datos);
        } catch (e) {
          console.error("oyente de eventos falló:", e);
        }
      }
    },
    get cantidad() {
      return oyentes.size;
    },
  };
}

export type Bus = ReturnType<typeof crearBus>;
