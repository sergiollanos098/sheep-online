/** Copia profunda rápida: el estado del juego es JSON puro (sin fechas, mapas ni funciones). */
export function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}
