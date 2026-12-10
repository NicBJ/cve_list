import { join } from "node:path";
import { config } from "./config";
import { abrirDb } from "./db";
import { crearSincronizadorDelta } from "./delta";
import { crearEstado } from "./estado";
import { crearBus } from "./eventos";
import { META_LINEA_BASE, cargarLineaBase } from "./linea-base";
import { crearServidor } from "./servidor";

const db = abrirDb(join(config.dataDir, "cves.sqlite"));
const bus = crearBus();
const estado = crearEstado(db, bus);
if (db.getMeta(META_LINEA_BASE) !== "1") estado.fijarFase("linea-base");

const servidor = crearServidor({ db, estado, bus, puerto: config.puerto });
console.log(`CVE List escuchando en http://localhost:${servidor.port}`);

const delta = crearSincronizadorDelta({
  db, estado, bus, urlDeltaLog: config.urlDeltaLog, concurrencia: config.concurrencia,
});

let ocupado = false;
async function sincronizar() {
  // La línea base puede durar más que el intervalo: no se solapa con el siguiente tick.
  if (ocupado) return;
  ocupado = true;
  try {
    const listo = await cargarLineaBase({
      db, estado, dataDir: config.dataDir, urlRelease: config.urlRelease, tamanoLote: config.tamanoLote,
    });
    if (listo) await delta();
  } finally {
    ocupado = false;
  }
}

sincronizar();
setInterval(sincronizar, config.intervaloMs);

for (const senal of ["SIGINT", "SIGTERM"] as const) {
  process.on(senal, () => {
    servidor.stop(true);
    db.cerrar();
    process.exit(0);
  });
}
