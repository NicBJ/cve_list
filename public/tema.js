const TEMAS = ["claro", "oscuro"];

export function resolverTema(guardado, prefiereOscuro) {
  if (TEMAS.includes(guardado)) return guardado;
  return prefiereOscuro ? "oscuro" : "claro";
}

export function alternarTema(actual, almacen) {
  const nuevo = actual === "oscuro" ? "claro" : "oscuro";
  almacen.setItem("tema", nuevo);
  return nuevo;
}

export function aplicarTema(tema) {
  document.documentElement.dataset.tema = tema;
}
