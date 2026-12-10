import { describe, expect, test } from "bun:test";
import { extraerResumen } from "../src/resumen";
import { fixture } from "./ayuda";

describe("Resumen de un registro CVE 5.x", () => {
  test("Registro publicado con CVSS 3.1", async () => {
    const r = extraerResumen(await fixture("publicado-v31"));
    expect(r).toEqual({
      id: "CVE-2024-12345",
      anio: 2024,
      estado: "PUBLISHED",
      fecha_publicacion: "2024-12-01T12:00:00.000Z",
      fecha_actualizacion: "2024-12-05T08:30:00.000Z",
      fecha_reserva: "2024-11-01T10:00:00.000Z",
      titulo: "Desbordamiento de búfer en OpenSSL",
      cvss: 9.8,
      severidad: "CRITICAL",
      proveedor: "OpenSSL",
      producto: "OpenSSL",
    });
  });

  test("Sin título usa la descripción en inglés", async () => {
    const r = extraerResumen(await fixture("sin-titulo-es-en"));
    expect(r.titulo).toBe("Denial of service in the server.");
  });

  test("CVSS v2 sin baseSeverity deriva la severidad del puntaje", async () => {
    const r = extraerResumen(await fixture("sin-titulo-es-en"));
    expect(r.cvss).toBe(5);
    expect(r.severidad).toBe("MEDIUM");
  });

  test("Prefiere CVSS 4.0 y recurre al ADP", async () => {
    const v4 = extraerResumen(await fixture("cvss-v4-y-v31"));
    expect(v4.cvss).toBe(8.7);
    expect(v4.severidad).toBe("HIGH");
    const adp = extraerResumen(await fixture("solo-adp"));
    expect(adp.cvss).toBe(6.1);
    expect(adp.severidad).toBe("MEDIUM");
  });

  test("Registro rechazado sin métricas", async () => {
    const r = extraerResumen(await fixture("rechazado"));
    expect(r.estado).toBe("REJECTED");
    expect(r.titulo).toBe("DO NOT USE THIS CANDIDATE NUMBER. Duplicate of CVE-2021-0001.");
    expect(r.cvss).toBeNull();
    expect(r.severidad).toBeNull();
    expect(r.fecha_publicacion).toBeNull();
  });

  test("Registro sin cveId se rechaza", () => {
    expect(() => extraerResumen({ containers: {} })).toThrow();
  });
});
