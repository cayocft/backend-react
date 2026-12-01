// Ventana de tiempo para eliminar contenido propio: solo se puede
// borrar un post o comentario dentro de los 5 minutos posteriores
// a su creación. Pasado ese tiempo queda permanentemente.
export const DELETE_WINDOW_MS = 5 * 60 * 1000;

export function withinDeleteWindow(createdAt) {
  return Date.now() - createdAt.getTime() <= DELETE_WINDOW_MS;
}
