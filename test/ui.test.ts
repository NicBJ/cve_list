import { test, expect } from "bun:test";
import { filaHtml, armarConsulta, textoEstado, escapar } from "../public/ui.js";

const base = {
  id: "CVE-2024-0001", estado: "PUBLISHED", titulo: "Fallo en libfoo", cvss: 7.5,
  severidad: "HIGH", proveedor: "ACME", producto: "libfoo",
  fecha_publicacion: "2024-03-01T00:00:00Z", fecha_actualizacion: "2024-03-02T00:00:00Z",
};

test("Fila con enlace y severidad", () => {
  const html = filaHtml(base, new Map());
  expect(html).toContain("https://www.cve.org/CVERecord?id=CVE-2024-0001");
  expect(html).toContain('target="_blank"');
  expect(html).toContain("sev-high");
});

test("Fila sin severidad muestra etiqueta neutra", () => {
  const html = filaHtml({ ...base, severidad: null, cvss: null }, new Map());
  expect(html).toContain("sev-sin");
  expect(html).toContain("sin severidad");
});

test("Título con HTML se escapa", () => {
  const html = filaHtml({ ...base, titulo: "<script>alert(1)</script>" }, new Map());
  expect(html).toContain("&lt;script&gt;");
  expect(html).not.toContain("<script>");
  expect(escapar(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
});

test("Parámetros de consulta", () => {
  const url = new URL(
    armarConsulta({ q: "openssl", severidades: ["CRITICAL", "HIGH"], anio: "2024", pagina: 3 }),
    "http://localhost",
  );
  expect(url.pathname).toBe("/api/cves");
  expect(url.searchParams.get("q")).toBe("openssl");
  expect(url.searchParams.get("severidad")).toBe("CRITICAL,HIGH");
  expect(url.searchParams.get("anio")).toBe("2024");
  expect(url.searchParams.get("pagina")).toBe("3");
});

test("Consulta omite parámetros vacíos", () => {
  expect(armarConsulta({ q: "", severidades: [], anio: "", pagina: 1 })).toBe("/api/cves?pagina=1");
});

test("Texto del estado durante la línea base", () => {
  const t = textoEstado({ total: 0, ultimaSincronizacion: null, fase: "linea-base", progreso: { procesados: 250, total: 1000 } });
  expect(t).toContain("sincronizando");
  expect(t).toContain("25 %");
});

test("Texto del estado al día y con error", () => {
  expect(textoEstado({ total: 1, ultimaSincronizacion: null, fase: "al-dia", progreso: null })).toContain("sin sincronizar aún");
  expect(textoEstado({ total: 1, ultimaSincronizacion: "2024-03-01T10:00:00Z", fase: "al-dia", progreso: null })).toContain("Última sincronización:");
  expect(textoEstado({ total: 1, ultimaSincronizacion: null, fase: "error", progreso: null, error: "sin red" })).toContain("sin red");
});

test("Marca en fila recibida por SSE", () => {
  const html = filaHtml(base, new Map([["CVE-2024-0001", "nuevo"]]));
  expect(html).toContain("nuevo");
  expect(html).toContain('data-marca="nuevo"');
  expect(filaHtml(base, new Map())).not.toContain("data-marca");
});
