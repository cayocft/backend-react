// Helpers de paginación cursor-based (estilo infinite scroll / "cargar más").
// El cursor es el `id` (ObjectId) del último elemento de la página anterior.
// Orden: createdAt descendente, con _id como desempate para que sea estable.

export function parseLimit(value, { defaultValue = 10, max = 50 } = {}) {
  const n = parseInt(value, 10);
  if (Number.isNaN(n)) return defaultValue;
  return Math.min(Math.max(n, 1), max);
}

// Condición "más antiguos que el cursor" para listas ordenadas por
// { createdAt: -1, _id: -1 }: fecha menor, o misma fecha con _id menor.
export function olderThanCursor(createdAt, id) {
  return {
    $or: [{ createdAt: { $lt: createdAt } }, { createdAt, _id: { $lt: id } }],
  };
}
