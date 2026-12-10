import { describe, expect, test } from "bun:test";
import { abrirDb } from "../src/db";
import { resumen } from "./ayuda";

describe("Almacenamiento idempotente en SQLite", () => {
  test("Reaplicar un registro no duplica", () => {
    const db = abrirDb(":memory:");
    db.guardarLote([resumen({ id: "CVE-2024-0001", titulo: "primero" })]);
    db.guardarLote([resumen({ id: "CVE-2024-0001", titulo: "último" })]);
    expect(db.contar()).toBe(1);
    expect(db.consultar({ pagina: 1, tamano: 10 }).items[0].titulo).toBe("último");
  });

  test("Metadatos se guardan y borran", () => {
    const db = abrirDb(":memory:");
    expect(db.getMeta("cursor_delta")).toBeNull();
    db.setMeta("cursor_delta", "2026-01-01T00:00:00.000Z");
    expect(db.getMeta("cursor_delta")).toBe("2026-01-01T00:00:00.000Z");
    db.setMeta("cursor_delta", null);
    expect(db.getMeta("cursor_delta")).toBeNull();
  });

  test("Búsqueda de texto escapa comodines de LIKE", () => {
    const db = abrirDb(":memory:");
    db.guardarLote([
      resumen({ id: "CVE-2024-0001", titulo: "100% falla" }),
      resumen({ id: "CVE-2024-0002", titulo: "1000 fallas" }),
    ]);
    const r = db.consultar({ pagina: 1, tamano: 10, q: "100%" });
    expect(r.items.map((i) => i.id)).toEqual(["CVE-2024-0001"]);
  });

  test("Filtro SIN trae solo los sin severidad", () => {
    const db = abrirDb(":memory:");
    db.guardarLote([
      resumen({ id: "CVE-2024-0001", severidad: "HIGH" }),
      resumen({ id: "CVE-2024-0002" }),
    ]);
    const r = db.consultar({ pagina: 1, tamano: 10, severidades: ["SIN"] });
    expect(r.items.map((i) => i.id)).toEqual(["CVE-2024-0002"]);
    expect(r.total).toBe(1);
  });
});
