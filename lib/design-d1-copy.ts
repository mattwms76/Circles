import { t } from "./i18n";

/** Shared-catalog adapters; fixed pairs below support retained-status matching only. */
export const DESIGN_D1_MESSAGES = {
  deleteReview: [
    "An open safety review or retained circle evidence can block deletion; if blocked, your account stays in place. Deletion at connected services may still be pending or unavailable after your Circles account is deleted.",
    "Una revisión de seguridad abierta o las pruebas conservadas de un círculo pueden impedir la eliminación; en ese caso, tu cuenta permanece. La eliminación en servicios conectados puede seguir pendiente o no estar disponible después de eliminar tu cuenta de Circles.",
  ],
  receiptSavedOutcome: [
    "Your Circles account was deleted. Keep this private receipt to check deletion at connected services. It cannot be used to sign in.",
    "Tu cuenta de Circles se eliminó. Conserva este comprobante privado para consultar la eliminación en servicios conectados. No permite iniciar sesión.",
  ],
  saveAccountReceipt: [
    "Save private erasure receipt",
    "Guardar comprobante privado de eliminación",
  ],
  finishSignOut: [
    "Finish secure sign-out",
    "Finalizar el cierre seguro de sesión",
  ],
  homeError: [
    "We couldn’t load your moments. Check your connection, then choose Retry loading moments.",
    "No pudimos cargar tus momentos. Comprueba tu conexión y elige Reintentar cargar momentos.",
  ],
  homeRetry: ["Retry loading moments", "Reintentar cargar momentos"],
  ageFormat: [
    "Enter a real date of birth as YYYY-MM-DD, then choose Continue.",
    "Introduce una fecha de nacimiento válida con el formato AAAA-MM-DD y elige Continuar.",
  ],
  ageFuture: [
    "Your date of birth cannot be in the future. Check the date, then choose Continue.",
    "Tu fecha de nacimiento no puede estar en el futuro. Comprueba la fecha y elige Continuar.",
  ],
  ageYear: [
    "Check your birth year, then choose Continue.",
    "Comprueba tu año de nacimiento y elige Continuar.",
  ],
  ageSaveError: [
    "We couldn’t confirm your date of birth. Your entry is still here. Check your connection, then choose Continue to try again.",
    "No pudimos confirmar tu fecha de nacimiento. Lo que escribiste sigue aquí. Comprueba tu conexión y elige Continuar para reintentarlo.",
  ],
  deleteError: [
    "We couldn’t confirm account deletion. Keep this screen open, check your sign-in details, then try Delete my account now again. An open safety review can block deletion.",
    "No pudimos confirmar la eliminación de la cuenta. Mantén esta pantalla abierta, comprueba tus datos de acceso y vuelve a elegir Eliminar mi cuenta ahora. Una revisión de seguridad abierta puede impedir la eliminación.",
  ],
  deletePartial: [
    "Your Circles account was deleted, but saving your receipt or finishing sign-out could not be confirmed. Save the private receipt below, then choose Finish secure sign-out. Deletion with connected services may still be pending.",
    "Tu cuenta de Circles se eliminó, pero no pudimos confirmar que el comprobante se guardara o que se cerrara la sesión. Guarda el comprobante privado de abajo y elige Finalizar el cierre seguro de sesión. La eliminación en servicios conectados puede seguir pendiente.",
  ],
  receiptSaveError: [
    "We couldn’t save your receipt. Keep this screen open and your receipt private, then try saving it again.",
    "No pudimos guardar tu comprobante. Mantén esta pantalla abierta y el comprobante privado; vuelve a intentar guardarlo.",
  ],
  signOutError: [
    "Sign-out is not finished. We couldn’t confirm that your session and private data were safely cleared. Account access stays paused. Check your connection, then choose Retry secure sign-out.",
    "El cierre de sesión no ha terminado. No pudimos confirmar que tu sesión y tus datos privados se eliminaran de forma segura. El acceso a la cuenta sigue pausado. Comprueba tu conexión y elige Reintentar el cierre seguro de sesión.",
  ],
  details: ["Details", "Detalles"],
  hideDetails: ["Hide details", "Ocultar detalles"],
  signOutDetails: [
    "Secure sign-out checks your session, saved sign-in information, private images, queued text and account screens. One or more checks still needs confirmation. Retrying repeats these checks; it does not reopen account access early.",
    "El cierre seguro comprueba tu sesión, los datos de acceso guardados, las imágenes privadas, el texto en cola y las pantallas de la cuenta. Falta confirmar una o más comprobaciones. Reintentar repite estas comprobaciones sin reabrir antes el acceso a la cuenta.",
  ],
  blockError: [
    "We couldn’t confirm the block for {name}. Check your connection, then choose Block again.",
    "No pudimos confirmar el bloqueo de {name}. Comprueba tu conexión y vuelve a elegir Bloquear.",
  ],
  muteError: [
    "We couldn’t confirm the mute change for {name}. Check your connection, then try the mute action again.",
    "No pudimos confirmar el cambio de silencio de {name}. Comprueba tu conexión y vuelve a intentar la acción de silenciar.",
  ],
  unblockError: [
    "We couldn’t confirm the unblock. Check your connection, then choose Unblock again.",
    "No pudimos confirmar que se quitara el bloqueo. Comprueba tu conexión y vuelve a elegir Desbloquear.",
  ],
  unmuteError: [
    "We couldn’t confirm the unmute. Check your connection, then choose Unmute again.",
    "No pudimos confirmar que se quitara el silencio. Comprueba tu conexión y vuelve a elegir Dejar de silenciar.",
  ],
  erasureWait: [
    "Finish secure sign-out before checking your deletion receipt. Private receipts are hidden while an account is signed in.",
    "Finaliza el cierre seguro de sesión antes de consultar tu comprobante de eliminación. Los comprobantes privados se ocultan mientras haya una cuenta con sesión iniciada.",
  ],
  erasureReadError: [
    "We couldn’t load your deletion receipt. Enter your saved private receipt, then choose Check deletion progress.",
    "No pudimos cargar tu comprobante de eliminación. Introduce tu comprobante privado guardado y elige Consultar el progreso de eliminación.",
  ],
  erasureCheckError: [
    "We couldn’t check deletion progress. Keep your receipt private, check your connection, then choose Check deletion progress again.",
    "No pudimos consultar el progreso de eliminación. Mantén tu comprobante privado, comprueba tu conexión y vuelve a elegir Consultar el progreso de eliminación.",
  ],
  receiptTitle: ["Deletion receipt", "Comprobante de eliminación"],
  receiptHeading: ["Your deletion receipt", "Tu comprobante de eliminación"],
  receiptHelper: [
    "This private receipt lets you check deletion progress, not sign in or see account data. Keep it safe and do not share it.",
    "Este comprobante privado permite consultar el progreso de eliminación, no iniciar sesión ni ver datos de la cuenta. Guárdalo de forma segura y no lo compartas.",
  ],
  checkErasure: [
    "Check deletion progress",
    "Consultar el progreso de eliminación",
  ],
  localDeleted: [
    "Your Circles account was deleted.",
    "Tu cuenta de Circles se eliminó.",
  ],
  erasureComplete: [
    "Deletion of supported sign-in information at connected services is complete. This does not delete your Google account or every record a service may retain.",
    "La eliminación de los datos de acceso compatibles en servicios conectados ha terminado. Esto no elimina tu cuenta de Google ni todos los registros que un servicio pueda conservar.",
  ],
  erasurePending: [
    "Deletion at connected services is still pending. Keep your private receipt to check progress or retry when available.",
    "La eliminación en servicios conectados sigue pendiente. Conserva tu comprobante privado para consultar el progreso o reintentar cuando esté disponible.",
  ],
  erasureUnavailable: [
    "Deletion at connected services is unavailable. Your Circles account was deleted, but your Google account and records held by other services may remain. Keep your private receipt.",
    "La eliminación en servicios conectados no está disponible. Tu cuenta de Circles se eliminó, pero tu cuenta de Google y los registros de otros servicios pueden permanecer. Conserva tu comprobante privado.",
  ],
  saveReceipt: [
    "Save private deletion receipt",
    "Guardar comprobante privado de eliminación",
  ],
  retryErasure: [
    "Retry deletion at connected services",
    "Reintentar la eliminación en servicios conectados",
  ],
  retrySeconds: [
    "You can try again in {seconds} seconds.",
    "Puedes reintentarlo en {seconds} segundos.",
  ],
} as const;

export type DesignD1Key = keyof typeof DESIGN_D1_MESSAGES;
export function d1Copy(
  key: DesignD1Key,
  values: Record<string, string | number> = {},
): string {
  switch (key) {
    case "deleteReview":
      return t("account.d1DeleteReview");
    case "receiptSavedOutcome":
      return t("account.d1ReceiptSavedOutcome");
    case "saveAccountReceipt":
      return t("account.d1SaveAccountReceipt");
    case "finishSignOut":
      return t("auth.d1FinishSignOut");
    case "homeError":
      return t("feed.d1HomeError");
    case "homeRetry":
      return t("feed.d1HomeRetry");
    case "ageFormat":
      return t("ageGate.d1AgeFormat");
    case "ageFuture":
      return t("ageGate.d1AgeFuture");
    case "ageYear":
      return t("ageGate.d1AgeYear");
    case "ageSaveError":
      return t("ageGate.d1AgeSaveError");
    case "deleteError":
      return t("account.d1DeleteError");
    case "deletePartial":
      return t("account.d1DeletePartial");
    case "receiptSaveError":
      return t("account.d1ReceiptSaveError");
    case "signOutError":
      return t("auth.d1SignOutError");
    case "details":
      return t("common.d1Details");
    case "hideDetails":
      return t("common.d1HideDetails");
    case "signOutDetails":
      return t("auth.d1SignOutDetails");
    case "blockError":
      return t("safety.d1BlockError", { name: values.name ?? "{name}" });
    case "muteError":
      return t("safety.d1MuteError", { name: values.name ?? "{name}" });
    case "unblockError":
      return t("safety.d1UnblockError");
    case "unmuteError":
      return t("safety.d1UnmuteError");
    case "erasureWait":
      return t("account.d1ErasureWait");
    case "erasureReadError":
      return t("account.d1ErasureReadError");
    case "erasureCheckError":
      return t("account.d1ErasureCheckError");
    case "receiptTitle":
      return t("account.d1ReceiptTitle");
    case "receiptHeading":
      return t("account.d1ReceiptHeading");
    case "receiptHelper":
      return t("account.d1ReceiptHelper");
    case "checkErasure":
      return t("account.d1CheckErasure");
    case "localDeleted":
      return t("account.d1LocalDeleted");
    case "erasureComplete":
      return t("account.d1ErasureComplete");
    case "erasurePending":
      return t("account.d1ErasurePending");
    case "erasureUnavailable":
      return t("account.d1ErasureUnavailable");
    case "saveReceipt":
      return t("account.d1SaveReceipt");
    case "retryErasure":
      return t("account.d1RetryErasure");
    case "retrySeconds":
      return t("account.d1RetrySeconds", {
        seconds: values.seconds ?? "{seconds}",
      });
  }
}

/** Translate only exact fixed D1 outcomes; never translate user-authored text or diagnostics. */
export function localizeD1StatusMessage(message: string | null | undefined) {
  if (!message) return message;
  const key = (Object.keys(DESIGN_D1_MESSAGES) as DesignD1Key[]).find((key) => {
    const pair = DESIGN_D1_MESSAGES[key];
    return (
      !pair[0].includes("{") && pair.some((value) => value === message.trim())
    );
  });
  return key ? d1Copy(key) : message;
}

/** Shared parser stays authoritative; only its bounded, known client reasons are translated. */
export function d1AgeValidationCopy(reason: string): string {
  if (reason === "Date of birth cannot be in the future.")
    return d1Copy("ageFuture");
  if (reason === "Check the year of your date of birth.")
    return d1Copy("ageYear");
  return d1Copy("ageFormat");
}
