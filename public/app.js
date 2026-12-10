import { resolverTema, alternarTema, aplicarTema } from "./tema.js";
import { filaHtml, armarConsulta, textoEstado, totalPaginas } from "./ui.js";

const $ = (sel) => document.querySelector(sel);
const TAMANO = 50;
const marcas = new Map();
const filtros = { q: "", severidades: [], anio: "", pagina: 1, tamano: TAMANO };
let ultimaConsulta = 0;

function iniciarTema() {
  const boton = $('[data-accion="tema"]');
  const pintar = () => {
    const t = document.documentElement.dataset.tema;
    boton.textContent = t === "oscuro" ? "☀ Modo claro" : "☾ Modo oscuro";
  };
  if (!document.documentElement.dataset.tema) {
    let guardado = null;
    try { guardado = localStorage.getItem("tema"); } catch {}
    aplicarTema(resolverTema(guardado, matchMedia("(prefers-color-scheme: dark)").matches));
  }
  pintar();
  boton.addEventListener("click", () => {
    let nuevo;
    try {
      nuevo = alternarTema(document.documentElement.dataset.tema, localStorage);
    } catch {
      nuevo = document.documentElement.dataset.tema === "oscuro" ? "claro" : "oscuro";
    }
    aplicarTema(nuevo);
    pintar();
  });
}

async function cargar() {
  const yo = ++ultimaConsulta;
  try {
    const r = await fetch(armarConsulta(filtros));
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const datos = await r.json();
    if (yo !== ultimaConsulta) return;
    const cuerpo = $('[data-region="filas"]');
    cuerpo.innerHTML = datos.items.length
      ? datos.items.map((c) => filaHtml(c, marcas)).join("")
      : `<tr><td colspan="5" class="vacio" data-region="vacio">No hay CVEs que coincidan con la búsqueda.</td></tr>`;
    $('[data-region="total"]').textContent = `${datos.total.toLocaleString("es-CL")} resultados`;
    const paginas = totalPaginas(datos.total, datos.tamano);
    $('[data-region="pagina"]').textContent = `Página ${datos.pagina} de ${paginas}`;
    $('[data-accion="anterior"]').disabled = datos.pagina <= 1;
    $('[data-accion="siguiente"]').disabled = datos.pagina >= paginas;
    $('[data-region="error"]').hidden = true;
  } catch (e) {
    if (yo !== ultimaConsulta) return;
    const el = $('[data-region="error"]');
    el.textContent = `No se pudo cargar el listado: ${e.message}`;
    el.hidden = false;
  }
}

function volverAPrimera() {
  filtros.pagina = 1;
  cargar();
}

function iniciarControles() {
  let espera;
  $('[data-control="buscar"]').addEventListener("input", (ev) => {
    clearTimeout(espera);
    espera = setTimeout(() => {
      filtros.q = ev.target.value;
      volverAPrimera();
    }, 300);
  });

  const anio = $('[data-control="anio"]');
  anio.innerHTML =
    `<option value="">Todos</option>` +
    Array.from({ length: new Date().getFullYear() - 1999 + 1 }, (_, i) => new Date().getFullYear() - i)
      .map((a) => `<option value="${a}">${a}</option>`)
      .join("");
  anio.addEventListener("change", () => {
    filtros.anio = anio.value;
    volverAPrimera();
  });

  for (const cb of document.querySelectorAll("[data-severidad-filtro]")) {
    cb.addEventListener("change", () => {
      filtros.severidades = [...document.querySelectorAll("[data-severidad-filtro]:checked")].map((c) => c.value);
      volverAPrimera();
    });
  }

  $('[data-accion="anterior"]').addEventListener("click", () => {
    if (filtros.pagina > 1) { filtros.pagina--; cargar(); }
  });
  $('[data-accion="siguiente"]').addEventListener("click", () => {
    filtros.pagina++;
    cargar();
  });
}

let faseAnterior = null;

function mostrarEstado(estado) {
  // Al terminar la línea base la base pasa de vacía a completa: hay que volver a pedir el listado.
  if (faseAnterior === "linea-base" && estado.fase !== "linea-base") cargar();
  faseAnterior = estado.fase;
  const el = $('[data-region="estado"]');
  el.textContent = textoEstado(estado);
  el.dataset.fase = estado.fase;
}

function iniciarEventos() {
  const es = new EventSource("/api/eventos");
  es.addEventListener("estado", (ev) => mostrarEstado(JSON.parse(ev.data)));
  es.addEventListener("cves", (ev) => {
    const { items } = JSON.parse(ev.data);
    for (const { id, nuevo } of items) {
      const previa = marcas.get(id);
      marcas.set(id, nuevo ? "nuevo" : previa === "nuevo" ? "nuevo" : "actualizado");
    }
    cargar();
  });
}

iniciarTema();
iniciarControles();
cargar();
fetch("/api/estado").then((r) => r.json()).then(mostrarEstado).catch(() => {});
iniciarEventos();
