import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { crearServidor } from "../src/servidor";
import { entorno, resumen } from "./ayuda";

const ent = entorno();
let servidor: ReturnType<typeof crearServidor>;
let base: string;

beforeAll(() => {
  ent.db.guardarLote([
    resumen({ id: "CVE-2024-1201", fecha_publicacion: "2024-05-01T00:00:00Z", titulo: "Falla en OpenSSL", severidad: "CRITICAL", cvss: 9.8 }),
    resumen({ id: "CVE-2024-1299", fecha_publicacion: "2024-04-01T00:00:00Z", titulo: "XSS", proveedor: "Acme", severidad: "HIGH" }),
    resumen({ id: "CVE-2024-0500", fecha_publicacion: "2024-03-01T00:00:00Z", titulo: "Otra", producto: "openssl-lib", severidad: "LOW" }),
    resumen({ id: "CVE-2023-0001", fecha_publicacion: "2023-02-01T00:00:00Z", titulo: "Vieja", severidad: "CRITICAL" }),
    resumen({ id: "CVE-2022-0002", fecha_publicacion: "2022-01-01T00:00:00Z", titulo: "Más vieja" }),
    resumen({ id: "CVE-2021-0003", estado: "REJECTED", titulo: "Rechazada sin fecha" }),
  ]);
  servidor = crearServidor({ db: ent.db, estado: ent.estado, bus: ent.bus, puerto: 0, keepAliveMs: 50 });
  base = `http://localhost:${servidor.port}`;
});
afterAll(() => servidor.stop(true));

const pedir = async (ruta: string) => {
  const r = await fetch(base + ruta);
  return { status: r.status, cuerpo: (await r.json()) as any };
};

describe("Servidor local", () => {
  test("Sirve la página", async () => {
    const r = await fetch(base + "/");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("text/html");
    expect(await r.text()).toBe(await Bun.file(`${import.meta.dir}/../public/index.html`).text());
  });

  test("Ruta desconocida", async () => {
    expect((await fetch(base + "/api/no-existe")).status).toBe(404);
    expect((await fetch(base + "/no-existe.js")).status).toBe(404);
  });

  test("No sirve archivos fuera de public/", async () => {
    expect((await fetch(base + "/%2e%2e/package.json")).status).toBe(404);
  });
});

describe("Listado paginado de CVEs", () => {
  test("Paginación y orden", async () => {
    const todos = (await pedir("/api/cves")).cuerpo;
    expect(todos.items.map((i: any) => i.id)).toEqual([
      "CVE-2024-1201", "CVE-2024-1299", "CVE-2024-0500", "CVE-2023-0001", "CVE-2022-0002", "CVE-2021-0003",
    ]);
    const { cuerpo } = await pedir("/api/cves?tamano=2&pagina=2");
    expect(cuerpo.total).toBe(6);
    expect(cuerpo.pagina).toBe(2);
    expect(cuerpo.tamano).toBe(2);
    expect(cuerpo.items.map((i: any) => i.id)).toEqual(["CVE-2024-0500", "CVE-2023-0001"]);
    expect(Object.keys(cuerpo.items[0]).sort()).toEqual(
      ["cvss", "estado", "fecha_actualizacion", "fecha_publicacion", "id", "producto", "proveedor", "severidad", "titulo"],
    );
  });

  test("Búsqueda por id", async () => {
    const { cuerpo } = await pedir("/api/cves?q=cve-2024-12");
    expect(cuerpo.items.map((i: any) => i.id).sort()).toEqual(["CVE-2024-1201", "CVE-2024-1299"]);
    expect(cuerpo.total).toBe(2);
  });

  test("Búsqueda por texto", async () => {
    const { cuerpo } = await pedir("/api/cves?q=openssl");
    expect(cuerpo.items.map((i: any) => i.id)).toEqual(["CVE-2024-1201", "CVE-2024-0500"]);
    expect((await pedir("/api/cves?q=acme")).cuerpo.items.map((i: any) => i.id)).toEqual(["CVE-2024-1299"]);
  });

  test("Filtros de severidad y año", async () => {
    const { cuerpo } = await pedir("/api/cves?severidad=CRITICAL,HIGH&anio=2024");
    expect(cuerpo.items.map((i: any) => i.id)).toEqual(["CVE-2024-1201", "CVE-2024-1299"]);
    expect(cuerpo.total).toBe(2);
  });

  test("Tamaño fuera de rango", async () => {
    expect((await pedir("/api/cves?tamano=1000")).cuerpo.tamano).toBe(100);
    expect((await pedir("/api/cves?tamano=0&pagina=-3")).cuerpo).toMatchObject({ tamano: 1, pagina: 1 });
  });

  test("Parámetros inválidos responden 400", async () => {
    expect((await pedir("/api/cves?severidad=GRAVE")).status).toBe(400);
    expect((await pedir("/api/cves?anio=dos-mil")).status).toBe(400);
  });
});

describe("Estado de sincronización", () => {
  test("Estado con base vacía cargando", async () => {
    const vacio = entorno();
    const s = crearServidor({ db: vacio.db, estado: vacio.estado, bus: vacio.bus, puerto: 0 });
    try {
      vacio.estado.fijarProgreso(10, 100);
      const r = await fetch(`http://localhost:${s.port}/api/estado`);
      expect(await r.json()).toEqual({
        total: 0, ultimaSincronizacion: null, fase: "linea-base", progreso: { procesados: 10, total: 100 },
      });
    } finally {
      s.stop(true);
    }
  });
});

describe("Eventos en vivo por SSE", () => {
  test("Recibe estado al conectar y CVEs nuevos", async () => {
    const control = new AbortController();
    const r = await fetch(base + "/api/eventos", { signal: control.signal });
    expect(r.headers.get("content-type")).toContain("text/event-stream");
    const lector = r.body!.getReader();
    const dec = new TextDecoder();
    let texto = "";
    const leerHasta = async (patron: string) => {
      while (!texto.includes(patron)) {
        const { value, done } = await lector.read();
        if (done) throw new Error("se cerró el stream");
        texto += dec.decode(value);
      }
    };

    await leerHasta("event: estado");
    ent.bus.emitir("cves", { items: [{ id: "CVE-2026-0001", nuevo: true }] });
    await leerHasta("event: cves");
    await leerHasta(": ping");

    const bloques = texto.split("\n\n").filter((b) => b.startsWith("event:"));
    expect(bloques[0]).toStartWith("event: estado\ndata: ");
    expect(bloques[1]).toBe('event: cves\ndata: {"items":[{"id":"CVE-2026-0001","nuevo":true}]}');

    const antes = ent.bus.cantidad;
    control.abort();
    for (let i = 0; i < 50 && ent.bus.cantidad >= antes; i++) await Bun.sleep(10);
    expect(ent.bus.cantidad).toBe(antes - 1);
  });
});
