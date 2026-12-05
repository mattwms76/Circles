import { t } from "./i18n";

export const designD2English = {
  discardTitle: "Discard this draft?",
  discardBody:
    "Your text, settings and selected media will be removed. This cannot be undone.",
  keepEditing: "Keep editing",
  discard: "Discard",
  modeTitle: "Remove this media and change mode?",
  modeBody:
    "This mode cannot use your selected media. Keep editing to retain your mode and preview, or discard the media to continue.",
  discardMedia: "Discard media and change mode",
  preview: "Planned start",
  invalidTime:
    "Choose a start time between 5 minutes and 30 days from now. Your title has been kept.",
  loadingSchedules: "Loading your schedules…",
  staleSchedules:
    "We couldn’t refresh your schedules. Previously loaded plans are shown, but actions are paused. Refresh schedules to check their current state.",
  checkingSchedules:
    "Refreshing schedules. Previously loaded plans are shown; actions are paused until the check finishes.",
  loadSchedulesError:
    "We couldn’t load your schedules. Refresh schedules to try again.",
  deniedSchedules:
    "Your schedules are unavailable for this account. Refresh schedules to check access again.",
  cancelError:
    "Cancellation is not confirmed. Refresh this schedule before retrying; it may already be cancelled or started.",
  cancelRetry: "Check and retry cancellation",
  cancelChecking: "Checking this schedule…",
  cancelUnavailable:
    "This plan is no longer upcoming. Cancellation was not confirmed; it may have started or been cancelled.",
} as const;
export const designD2Spanish: Record<keyof typeof designD2English, string> = {
  discardTitle: "¿Descartar este borrador?",
  discardBody:
    "Se eliminarán el texto, los ajustes y los archivos seleccionados. Esta acción no se puede deshacer.",
  keepEditing: "Seguir editando",
  discard: "Descartar",
  modeTitle: "¿Eliminar este archivo y cambiar de modo?",
  modeBody:
    "Este modo no admite el archivo seleccionado. Sigue editando para conservar el modo y la vista previa, o descarta el archivo para continuar.",
  discardMedia: "Descartar archivo y cambiar de modo",
  preview: "Inicio previsto",
  invalidTime:
    "Elige una hora entre 5 minutos y 30 días a partir de ahora. Se ha conservado el título.",
  loadingSchedules: "Cargando tus directos programados…",
  staleSchedules:
    "No pudimos actualizar tus directos programados. Se muestran los planes cargados antes, pero las acciones están pausadas. Actualiza los directos programados para comprobar su estado actual.",
  checkingSchedules:
    "Actualizando los directos programados. Se muestran los planes anteriores; las acciones están pausadas hasta terminar la comprobación.",
  loadSchedulesError:
    "No pudimos cargar tus directos programados. Actualízalos para volver a intentarlo.",
  deniedSchedules:
    "Los directos programados no están disponibles para esta cuenta. Actualízalos para comprobar el acceso de nuevo.",
  cancelError:
    "La cancelación no está confirmada. Actualiza este directo antes de volver a intentarlo; puede que ya esté cancelado o iniciado.",
  cancelRetry: "Comprobar y reintentar la cancelación",
  cancelChecking: "Comprobando este directo programado…",
  cancelUnavailable:
    "Este plan ya no aparece entre los próximos directos. La cancelación no está confirmada; puede que se haya iniciado o cancelado.",
};
export function designD2Copy(key: keyof typeof designD2English): string {
  switch (key) {
    case "discardTitle":
      return t("create.d2DiscardTitle");
    case "discardBody":
      return t("create.d2DiscardBody");
    case "keepEditing":
      return t("create.d2KeepEditing");
    case "discard":
      return t("create.d2Discard");
    case "modeTitle":
      return t("create.d2ModeTitle");
    case "modeBody":
      return t("create.d2ModeBody");
    case "discardMedia":
      return t("create.d2DiscardMedia");
    case "preview":
      return t("live.d2Preview");
    case "invalidTime":
      return t("live.d2InvalidTime");
    case "loadingSchedules":
      return t("live.d2LoadingSchedules");
    case "staleSchedules":
      return t("live.d2StaleSchedules");
    case "checkingSchedules":
      return t("live.d2CheckingSchedules");
    case "loadSchedulesError":
      return t("live.d2LoadSchedulesError");
    case "deniedSchedules":
      return t("live.d2DeniedSchedules");
    case "cancelError":
      return t("live.d2CancelError");
    case "cancelRetry":
      return t("live.d2CancelRetry");
    case "cancelChecking":
      return t("live.d2CancelChecking");
    case "cancelUnavailable":
      return t("live.d2CancelUnavailable");
  }
}

/** Translate only this phase's fixed retained outcomes; never user-authored text. */
export function localizeDesignD2Message(message: string | null): string | null {
  for (const key of Object.keys(
    designD2English,
  ) as (keyof typeof designD2English)[]) {
    if (message === designD2English[key] || message === designD2Spanish[key])
      return designD2Copy(key);
  }
  return message;
}

/** Access denial is different from a recoverable transport/refetch failure. */
export function designD2ScheduleDenied(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { data?: { code?: string }; code?: string };
  return ["FORBIDDEN", "UNAUTHORIZED", "NOT_FOUND"].includes(
    candidate.data?.code ?? candidate.code ?? "",
  );
}
