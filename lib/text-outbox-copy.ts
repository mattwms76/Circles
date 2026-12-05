import { getLocale } from "./i18n";
const en = {
  queue: "Queue text for reconnect",
  queueFailed: "Text was not safely queued. Your draft has been kept.",
  textLimit:
    "Text only, up to 5,000 characters. Queueing explicitly authorizes sending on reconnect.",
  changeFailed: "This queue change could not be saved. Try again.",
  replaying: "Reconciling queued text…",
  fifo: "Only explicitly queued text is sent automatically. An unresolved first item holds later items.",
  replay: "Reconnect and replay queued text",
  retryStorage: "Retry offline storage",
  empty: "No text is queued for this account.",
  post: "Moment",
  comment: "Comment",
  message: "Message",
  queued: "queued",
  pending: "pending",
  ambiguous: "unconfirmed",
  error: "needs attention",
  publicAudience: "Public audience",
  circle: "Circle",
  postParent: "Post",
  conversation: "Conversation",
  retry: "Retry original operation",
  discard: "Discard…",
  discardWarning:
    "Discard removes only this device's queued copy. A pending or unconfirmed write may already exist on the server; this does not cancel or delete it.",
  discardConfirm: "Discard local queued copy",
  keep: "Keep queued text",
  nativeStorage: "Stored in this device's secure storage.",
  browserStorage:
    "Stored in this browser's local storage, not encrypted by Circles. Avoid queueing sensitive text on shared devices.",
  signoutClear: "Sign-out clears the local queue.",
  queuedText: "Queued text",
  open: "Open queued text",
  close: "Close queued text",
  storageUnavailable:
    "Offline storage is unavailable. Your draft has been kept; retry storage before queueing.",
  replayFailed:
    "Replay could not complete. Queued text and original operation IDs have been kept.",
  typingOne: "Someone is typing…",
  typingMany: "People are typing…",
  messageRemoved:
    "This original message was already settled and is no longer available.",
  postRemoved:
    "This original moment was already settled and is no longer available.",
  commentRemoved:
    "This original comment was already settled and is no longer available.",
  safelyQueued: "Text safely queued for reconnect.",
  postQueued:
    "Text safely queued for reconnect. Its audience will be rechecked before sending.",
  originalKept:
    "Text was not safely queued. The original draft and operation identity have been kept.",
  commentUnconfirmed:
    "Comment delivery could not be confirmed. Retry keeps the original text and operation ID.",
  commentPending:
    "Delivery is unconfirmed. Retry preserves the original comment; queueing transfers only that same operation.",
  logoutIncomplete:
    "Secure sign-out is incomplete because queued text could not be removed from this device. Retry secure sign-out.",
} as const;
const es: Record<keyof typeof en, string> = {
  queue: "Poner texto en cola para reconectar",
  queueFailed:
    "No se pudo guardar el texto en la cola. Se ha conservado tu borrador.",
  textLimit:
    "Solo texto, hasta 5.000 caracteres. Al ponerlo en cola autorizas su envío cuando se restablezca la conexión.",
  changeFailed:
    "No se pudo guardar este cambio en la cola. Inténtalo de nuevo.",
  replaying: "Comprobando el texto en cola…",
  fifo: "Solo se envía automáticamente el texto que has puesto en cola. Un primer elemento sin resolver detiene los siguientes.",
  replay: "Reconectar y enviar el texto en cola",
  retryStorage: "Reintentar el almacenamiento sin conexión",
  empty: "Esta cuenta no tiene texto en cola.",
  post: "Momento",
  comment: "Comentario",
  message: "Mensaje",
  queued: "en cola",
  pending: "pendiente",
  ambiguous: "sin confirmar",
  error: "requiere atención",
  publicAudience: "Público",
  circle: "Círculo",
  postParent: "Publicación",
  conversation: "Conversación",
  retry: "Reintentar la operación original",
  discard: "Descartar…",
  discardWarning:
    "Descartar solo elimina la copia en cola de este dispositivo. Una publicación pendiente o sin confirmar puede existir ya en el servidor; esto no la cancela ni la elimina.",
  discardConfirm: "Descartar la copia local en cola",
  keep: "Conservar el texto en cola",
  nativeStorage: "Guardado en el almacenamiento seguro de este dispositivo.",
  browserStorage:
    "Guardado en el almacenamiento local de este navegador, sin cifrado de Circles. Evita poner texto sensible en cola en dispositivos compartidos.",
  signoutClear: "Cerrar sesión elimina la cola local.",
  queuedText: "Texto en cola",
  open: "Abrir texto en cola",
  close: "Cerrar texto en cola",
  storageUnavailable:
    "El almacenamiento sin conexión no está disponible. Se ha conservado tu borrador; reintenta el almacenamiento antes de ponerlo en cola.",
  replayFailed:
    "No se pudo completar el envío. Se han conservado el texto en cola y los identificadores originales de las operaciones.",
  typingOne: "Alguien está escribiendo…",
  typingMany: "Varias personas están escribiendo…",
  messageRemoved:
    "Este mensaje original ya se resolvió y ya no está disponible.",
  postRemoved: "Este momento original ya se resolvió y ya no está disponible.",
  commentRemoved:
    "Este comentario original ya se resolvió y ya no está disponible.",
  safelyQueued: "El texto se ha guardado en cola para reconectar.",
  postQueued:
    "El texto se ha guardado en cola para reconectar. Se comprobará de nuevo su público antes de enviarlo.",
  originalKept:
    "No se pudo guardar el texto en la cola. Se han conservado el borrador original y el identificador de la operación.",
  commentUnconfirmed:
    "No se pudo confirmar la entrega del comentario. El reintento conserva el texto y el identificador originales.",
  commentPending:
    "La entrega no está confirmada. El reintento conserva el comentario original; ponerlo en cola transfiere solo esa misma operación.",
  logoutIncomplete:
    "El cierre seguro de sesión no se ha completado porque no se pudo eliminar el texto en cola de este dispositivo. Reintenta el cierre seguro de sesión.",
};
/** Dedicated complete catalog avoids conflicting edits to the main locale registry. */
export function offlineText(key: keyof typeof en): string {
  return getLocale() === "es" ? es[key] : en[key];
}
export const offlineCopyKeys = Object.keys(en) as (keyof typeof en)[];
