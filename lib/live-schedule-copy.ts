import { getLocale } from "./i18n";

const en = {
  audience: "Audience",
  global: "Global live",
  circle: "Circle live",
  selectCircle: "Choose a circle",
  searchCircles: "Search your circles",
  moreCircles: "More circles",
  noCircles:
    "No approved circles match. You can schedule globally or check another circle.",
  unavailableCircle:
    "This circle is unavailable for hosting. Refresh your access before scheduling or starting.",
  accessChecking: "Checking current circle access…",
  start: "Start this schedule",
  openAudience: "Open this scheduled audience",
  mediaBoundary:
    "Only the host broadcasts. Direct (P2P) rooms support up to four viewers; server-selected SFU rooms use their configured capacity.",
  startConfirm:
    "Start this scheduled live moment? Camera and microphone setup opens next. Your audience stays the same.",
  cancelConfirm:
    "Cancel this schedule? It will leave your upcoming list and no further reminder will be attempted.",
  confirmCancel: "Cancel schedule",
  keep: "Keep schedule",
  reminderNote:
    "A reminder is attempted 15 minutes before the planned start, when notifications are available. You still choose when to go live.",
  reminderPending: "Reminder attempt pending. Push delivery is not guaranteed.",
  reminderAttempted: "Reminder attempted. This does not confirm delivery.",
  noUpcoming: "No upcoming schedules for this audience.",
  loadError:
    "We couldn’t load your schedules. Cached schedules are hidden until access is checked again.",
  writeError:
    "We couldn’t confirm this action. Refresh your schedules before trying again; the server may already have saved it.",
  startError:
    "We couldn’t confirm the start. Check the live lobby for your camera setup before starting again.",
  checkLobby: "Check live lobby",
  refresh: "Refresh schedules",
  saved: "Schedule saved. Going live still requires your action.",
  cancelled: "Schedule cancelled.",
  scheduleInCircle: "Schedule a circle live",
  context: "Schedule and upcoming live moments",
  invalidContext:
    "This schedule link has an invalid circle. Open the circle again rather than changing its audience.",
  currentAudience: "Scheduled audience",
  outsideWindow:
    "This schedule can be started within 24 hours of its planned time. Refresh when it is nearer.",
} as const;
const es: Record<keyof typeof en, string> = {
  audience: "Audiencia",
  global: "En directo global",
  circle: "En directo del círculo",
  selectCircle: "Elige un círculo",
  searchCircles: "Busca tus círculos",
  moreCircles: "Más círculos",
  noCircles:
    "No hay círculos aprobados que coincidan. Puedes programar un directo global o buscar otro círculo.",
  unavailableCircle:
    "Este círculo no está disponible para emitir. Actualiza tu acceso antes de programar o iniciar.",
  accessChecking: "Comprobando el acceso actual al círculo…",
  start: "Iniciar este directo programado",
  openAudience: "Abrir la audiencia programada",
  mediaBoundary:
    "Solo emite la persona anfitriona. Las salas directas (P2P) admiten hasta cuatro espectadores; las salas SFU elegidas por el servidor usan su capacidad configurada.",
  startConfirm:
    "¿Iniciar este directo programado? A continuación se abre la configuración de cámara y micrófono. La audiencia no cambia.",
  cancelConfirm:
    "¿Cancelar este directo programado? Se quitará de tus próximos directos y no se intentarán más recordatorios.",
  confirmCancel: "Cancelar directo programado",
  keep: "Mantener directo programado",
  reminderNote:
    "Se intenta enviar un recordatorio 15 minutos antes de la hora prevista, si las notificaciones están disponibles. Tú eliges cuándo emitir.",
  reminderPending:
    "Recordatorio pendiente de intento. La entrega de notificaciones no está garantizada.",
  reminderAttempted:
    "Se intentó enviar el recordatorio. Esto no confirma su entrega.",
  noUpcoming: "No hay directos programados para esta audiencia.",
  loadError:
    "No pudimos cargar tus directos programados. Los datos guardados se ocultan hasta comprobar el acceso de nuevo.",
  writeError:
    "No pudimos confirmar esta acción. Actualiza tus directos programados antes de volver a intentarlo; el servidor puede haberla guardado.",
  startError:
    "No pudimos confirmar el inicio. Busca la configuración de tu cámara en la sala de directos antes de volver a iniciar.",
  checkLobby: "Ver sala de directos",
  refresh: "Actualizar directos programados",
  saved: "Directo programado guardado. Para emitir todavía debes iniciarlo.",
  cancelled: "Directo programado cancelado.",
  scheduleInCircle: "Programar un directo del círculo",
  context: "Programación y próximos directos",
  invalidContext:
    "El enlace tiene un círculo no válido. Abre el círculo de nuevo en lugar de cambiar la audiencia.",
  currentAudience: "Audiencia programada",
  outsideWindow:
    "Este directo puede iniciarse dentro de las 24 horas de su hora prevista. Actualiza cuando esté más cerca.",
};
export function liveScheduleCopy(key: keyof typeof en): string {
  return getLocale() === "es" ? es[key] : en[key];
}
