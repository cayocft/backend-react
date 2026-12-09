# Prompt de ajuste: cuotas de subida en el panel de temas (muro privado)

**Rol:** Ajusta el panel de temas ya implementado para incorporar el control de
cuotas de subida que el backend acaba de agregar. NO reescribas el panel: solo
suma el manejo de cuotas y los nuevos casos de error.

## Contexto

El flujo `presign → PUT a R2 → confirm` no cambia. Lo nuevo es que el backend
limita subidas por **usuario/ventana**, **usuario/tema** y **muro** (archivos y
bytes), y exige una reserva para confirmar.

## Cambios en el contrato

1. **`POST .../items/presign`** ahora devuelve además `reservationId`
   (campo informativo, puedes ignorarlo o loguearlo para debug).

2. **`presign` y `confirm` pueden responder `429`** con:
   ```ts
   { error: string, reason: 'user_limit' | 'topic_limit' | 'wall_limit',
     limit: number, windowHours: number, resetsAt: string /* ISO */,
     wallFiles?: number, wallBytes?: number }
   ```
   y header **`Retry-After`** (segundos hasta `resetsAt`).

3. **`confirm` puede responder `409`** `"Subida no autorizada o ya
   confirmada"`: la reserva no existe, expiró (30 min) o ya se confirmó.
   Tratar como subida inválida → refrescar la lista y notificar al usuario
   que reintente la subida completa.

4. **Nuevo endpoint `GET /:topicId/items/quota`** (requiere token, miembro):
   ```ts
   { used: number, limit: number, remaining: number,
     resetsAt: string, wallFiles: number, wallBytes: number }
   ```

5. **`GET /:topicId/items`** ahora pagina: `?limit` (máx 200) y `?cursor`
   → `{ items, nextCursor }`. Si hoy renderizas los ítems anidados de
   `GET /walls/:id/topics` puedes ignorarlo; úsalo si algún tema crece mucho.

6. **Enlaces:** el backend rechaza protocolos que no sean `http`/`https`
   (400). Pre-valida en el formulario (`new URL(url)` y `protocol` http/https)
   para dar feedback inmediato.

## Qué implementar en la UI

- Al abrir el panel (o cada tema), consultar `items/quota` y mostrar un badge
  discreto: **"X de Y subidas disponibles"** (`remaining`/`limit`).
- Si `remaining === 0`: deshabilitar "Subir archivo" con tooltip/label
  "Se reinicia a las {HH:mm de resetsAt}".
- En `429`: toast "Límite de subidas alcanzado — se reinicia a las HH:mm"
  y mantener deshabilitado hasta `resetsAt` (usar también `Retry-After`
  como fallback). Distinguir `wall_limit` ("el muro está lleno, avisa al
  docente") de `user_limit`/`topic_limit` ("alcanzaste tu tope").
- En `409` del confirm: toast "La subida expiró o ya fue confirmada —
  reintenta" y refetch del tema.
- Mantener todo lo demás igual (mobile-first, bottom-sheet, action sheets,
  reglas de permisos owner/miembro y ventana de 15 min sin cambios).

## Criterio de aceptación

- Agotar los 10 cupos de la ventana muestra el estado de cuota agotada y
  bloquea nuevas subidas hasta `resetsAt` — sin llamadas al backend.
- Un tema lleno/muro lleno muestra el mensaje correcto según `reason`.
- Ningún flujo existente se rompe: subida OK sigue siendo 3 pasos.
