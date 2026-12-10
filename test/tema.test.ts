import { test, expect } from "bun:test";
import { resolverTema, alternarTema } from "../public/tema.js";

test("Sin elección respeta el sistema", () => {
  expect(resolverTema(null, true)).toBe("oscuro");
  expect(resolverTema(null, false)).toBe("claro");
  expect(resolverTema("basura", true)).toBe("oscuro");
});

test("Elección guardada manda", () => {
  expect(resolverTema("claro", true)).toBe("claro");
  expect(resolverTema("oscuro", false)).toBe("oscuro");
});

test("Alternar guarda la elección", () => {
  const llamadas: [string, string][] = [];
  const almacen = { setItem: (k: string, v: string) => llamadas.push([k, v]) } as unknown as Storage;
  expect(alternarTema("claro", almacen)).toBe("oscuro");
  expect(alternarTema("oscuro", almacen)).toBe("claro");
  expect(llamadas).toEqual([["tema", "oscuro"], ["tema", "claro"]]);
});
