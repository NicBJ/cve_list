export function escapar(texto) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const SEVERIDADES = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "NONE"];

function fechaLocal(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("es-CL");
}

function horaLocal(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString("es-CL");
}

function etiquetaSeveridad(cve) {
  const sev = SEVERIDADES.includes(cve.severidad) ? cve.severidad : null;
  const clase = sev ? `sev-${sev.toLowerCase()}` : "sev-sin";
  const texto = sev ?? "sin severidad";
  const cvss = typeof cve.cvss === "number" ? ` <span class="cvss">${escapar(cve.cvss.toFixed(1))}</span>` : "";
  return `<span class="sev ${clase}" data-severidad="${escapar(sev ?? "SIN")}">${escapar(texto)}</span>${cvss}`;
}

export function filaHtml(cve, marcas = new Map()) {
  const id = escapar(cve.id);
  const marca = marcas.get(cve.id);
  const htmlMarca =
    marca === "nuevo" || marca === "actualizado"
      ? ` <span class="marca marca-${marca}" data-marca="${marca}">${marca}</span>`
      : "";
  const titulo = cve.titulo ? escapar(cve.titulo) : "<em>(sin título)</em>";
  return (
    `<tr class="fila" data-cve="${id}">` +
    `<td class="col-id"><a href="https://www.cve.org/CVERecord?id=${encodeURIComponent(cve.id)}" target="_blank" rel="noopener">${id}</a>${htmlMarca}</td>` +
    `<td class="col-titulo">${titulo}</td>` +
    `<td class="col-sev">${etiquetaSeveridad(cve)}</td>` +
    `<td class="col-fecha" data-label="Publicado">${escapar(fechaLocal(cve.fecha_publicacion))}</td>` +
    `<td class="col-fecha" data-label="Actualizado">${escapar(fechaLocal(cve.fecha_actualizacion))}</td>` +
    `</tr>`
  );
}

export function armarConsulta({ q, severidades, anio, pagina, tamano } = {}) {
  const p = new URLSearchParams();
  if (q && q.trim()) p.set("q", q.trim());
  if (severidades && severidades.length) p.set("severidad", severidades.join(","));
  if (anio) p.set("anio", String(anio));
  if (pagina) p.set("pagina", String(pagina));
  if (tamano) p.set("tamano", String(tamano));
  const s = p.toString();
  return s ? `/api/cves?${s}` : "/api/cves";
}

export function textoEstado(estado) {
  if (!estado) return "";
  if (estado.fase === "error") {
    return `Error de sincronización${estado.error ? `: ${estado.error}` : ""}`;
  }
  if (estado.fase === "linea-base") {
    const pr = estado.progreso;
    const pct = pr && pr.total > 0 ? Math.floor((pr.procesados / pr.total) * 100) : 0;
    return `Base de datos: sincronizando… ${pct} %`;
  }
  if (!estado.ultimaSincronizacion) return "Última sincronización: sin sincronizar aún";
  return `Última sincronización: ${horaLocal(estado.ultimaSincronizacion)}`;
}

export function totalPaginas(total, tamano) {
  return Math.max(1, Math.ceil(total / (tamano || 50)));
}
