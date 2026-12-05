import { getLocale } from "./i18n";
/** Exclusive feature copy keeps the concurrently-owned base catalogs untouched. */
const ES: Readonly<Record<string, string>> = {
  "Choose profile photo": "Elegir foto de perfil",
  "Replace profile photo": "Cambiar foto de perfil",
  "Discard photo change": "Descartar el cambio de foto",
  "Allow photo library access to choose a profile photo.":
    "Permite el acceso a tus fotos para elegir una foto de perfil.",
  "Choose a JPEG, PNG or WebP profile photo.":
    "Elige una foto de perfil JPEG, PNG o WebP.",
  "Your photo could not be uploaded. Check photo permissions, format and connection, then try again.":
    "No se pudo subir la foto. Revisa los permisos, el formato y la conexión, e inténtalo de nuevo.",
  "Owner settings": "Configuración del propietario",
  "Circle name": "Nombre del círculo",
  "Circle description": "Descripción del círculo",
  Category: "Categoría",
  "Who can join": "Quién puede unirse",
  Public: "Público",
  "Private — host approval": "Privado — requiere aprobación",
  "Save circle settings": "Guardar la configuración del círculo",
  "Cancel settings changes": "Cancelar los cambios de configuración",
  "Hand over ownership": "Transferir la propiedad",
  "Choose an approved member. Current age, suspension and blocking eligibility is checked by the server before transfer.":
    "Elige un miembro aprobado. Antes de la transferencia, el servidor comprueba su edad, suspensiones y bloqueos actuales.",
  "Checking current owner permissions…":
    "Comprobando los permisos actuales del propietario…",
  "Circle permissions could not be checked. Settings and invitations are locked.":
    "No se pudieron comprobar los permisos del círculo. La configuración y las invitaciones están bloqueadas.",
  "Enter a 2–140 character name, description and supported category.":
    "Introduce un nombre de 2 a 140 caracteres, una descripción y una categoría válida.",
  "Permissions changed. Refresh this circle before continuing.":
    "Los permisos han cambiado. Actualiza este círculo antes de continuar.",
  "Circle settings saved.": "Configuración del círculo guardada.",
  "Ownership handed over. Your owner controls are no longer available.":
    "Propiedad transferida. Ya no tienes los controles del propietario.",
  "Circle deleted.": "Círculo eliminado.",
  "This action could not be confirmed. Refresh before retrying. Open reports, appeals or retained content can block deletion.":
    "No se pudo confirmar esta acción. Actualiza antes de reintentarlo. Los informes, apelaciones o contenidos retenidos pueden impedir la eliminación.",
  "Members could not be checked.": "No se pudieron comprobar los miembros.",
  "Retry members": "Volver a cargar los miembros",
  "No current approved successor is available in this page.":
    "No hay un sucesor aprobado disponible en esta página.",
  "Load more members": "Cargar más miembros",
  "Confirm handover? The selected member becomes owner and you become a moderator. This cannot be undone by you.":
    "¿Confirmar la transferencia? El miembro elegido será propietario y tú pasarás a ser moderador. No podrás deshacerlo.",
  "Confirm ownership handover": "Confirmar la transferencia de propiedad",
  "Review ownership handover": "Revisar la transferencia de propiedad",
  "Delete circle": "Eliminar círculo",
  "Deletion is permanent. Open review, appeals and retained third-party evidence block deletion; a blocked result does not mean this circle was deleted.":
    "La eliminación es permanente. Las revisiones, apelaciones y pruebas retenidas de terceros impiden eliminarlo. Un resultado bloqueado no significa que el círculo se haya eliminado.",
  "Confirm permanent circle deletion":
    "Confirmar la eliminación permanente del círculo",
  "Review circle deletion": "Revisar la eliminación del círculo",
  "Invite people": "Invitar a personas",
  "Private circles still require host approval. An invitation does not bypass age checks, bans or account policy.":
    "Los círculos privados siguen requiriendo aprobación. Las invitaciones no evitan las comprobaciones de edad, los bloqueos ni las políticas de cuenta.",
  "Invitation lifetime in seconds": "Duración de la invitación en segundos",
  "Maximum invitation uses": "Número máximo de usos de la invitación",
  "Use a lifetime of 300–604800 seconds and 1–100 uses.":
    "Elige una duración de 300 a 604800 segundos y entre 1 y 100 usos.",
  "Current manager permission is required.":
    "Se requieren permisos actuales de administración.",
  "Create invitation": "Crear invitación",
  "Invitation created. Save or share this link now; its token is returned only once.":
    "Invitación creada. Guarda o comparte el enlace ahora; su código solo se muestra una vez.",
  "Invitation revoked. Previously accepted memberships are not removed.":
    "Invitación revocada. Los miembros que ya se unieron no se eliminan.",
  "The issue response was not confirmed. It may have committed. Refresh the inventory and revoke any unwanted invitation before deliberately issuing a new link; the old token cannot be recovered.":
    "No se confirmó la respuesta de creación. La invitación podría haberse creado. Actualiza la lista y revoca las invitaciones no deseadas antes de crear otro enlace; el código anterior no se puede recuperar.",
  "This action could not be confirmed. Refresh permissions and invitation inventory before retrying.":
    "No se pudo confirmar la acción. Actualiza los permisos y la lista de invitaciones antes de reintentarlo.",
  "Sharing could not open. The link remains available here until you leave this screen.":
    "No se pudo abrir la opción de compartir. El enlace seguirá aquí hasta que salgas de esta pantalla.",
  "Share invitation link": "Compartir el enlace de invitación",
  "Hide one-time link": "Ocultar el enlace de un solo uso",
  "One-time invitation link": "Enlace de invitación mostrado una sola vez",
  "Invitation inventory": "Lista de invitaciones",
  "Invitation inventory could not be checked. No cached invitation authority is used.":
    "No se pudo comprobar la lista. Las invitaciones almacenadas en caché no conceden permisos.",
  "Refresh invitation inventory": "Actualizar la lista de invitaciones",
  "I reviewed the inventory — allow a new invitation":
    "He revisado la lista — permitir una nueva invitación",
  Revoked: "Revocada",
  Expired: "Caducada",
  Active: "Activa",
  "No invitations in this page.": "No hay invitaciones en esta página.",
  "Load more invitations": "Cargar más invitaciones",
  "Confirm invitation revocation": "Confirmar la revocación de la invitación",
  "Circles invitation": "Invitación a Circles",
  "Invitation unavailable": "Invitación no disponible",
  "Check the original invitation link or ask a circle host for a new invitation.":
    "Comprueba el enlace original o pide una nueva invitación al anfitrión del círculo.",
  "The invitation could not be retained safely. Stay on this page and try sign-in again.":
    "No se pudo conservar la invitación de forma segura. Permanece en esta página e intenta iniciar sesión de nuevo.",
  "This invitation changed. Refresh its preview before choosing again.":
    "Esta invitación ha cambiado. Actualiza la vista previa antes de elegir de nuevo.",
  "Invitation result did not match.":
    "El resultado no coincide con la invitación.",
  "You joined this circle.": "Te has unido a este círculo.",
  "Your request is pending host approval. The invitation does not grant private circle access.":
    "Tu solicitud está pendiente de aprobación. La invitación no concede acceso al círculo privado.",
  "The original membership is no longer active. This invitation does not restore cancelled membership. Ask a host for help.":
    "La membresía original ya no está activa. Esta invitación no restaura una membresía cancelada. Pide ayuda al anfitrión.",
  "Acceptance could not be confirmed. Refresh this invitation under your current account before retrying; it may already be joined or pending.":
    "No se pudo confirmar la aceptación. Actualiza la invitación con tu cuenta actual antes de reintentarlo; podrías haber ingresado o tener una solicitud pendiente.",
  "Circle invitation": "Invitación a un círculo",
  "A place for your people": "Un lugar para tu gente",
  "Invitation could not be checked": "No se pudo comprobar la invitación",
  "No cached invitation grants access. Check your connection and try again.":
    "Una invitación en caché no concede acceso. Comprueba tu conexión e inténtalo de nuevo.",
  "This link may be expired, exhausted, revoked or unavailable to this account. Ask the host for a new link.":
    "Este enlace puede haber caducado, agotado sus usos, sido revocado o no estar disponible para esta cuenta. Pide otro enlace al anfitrión.",
  "Sign in to preview this invitation. No account will be linked by matching email and joining is always your choice.":
    "Inicia sesión para ver la invitación. Ninguna cuenta se vinculará por coincidir el correo y unirte siempre será tu decisión.",
  "Complete the required account and age checks, then refresh this invitation. An invitation never bypasses those checks.":
    "Completa las comprobaciones de cuenta y edad y actualiza la invitación. Una invitación nunca evita esas comprobaciones.",
  "Refresh invitation after account checks":
    "Actualizar la invitación tras comprobar la cuenta",
  "Private — host approval required": "Privado — requiere aprobación",
  "Open circle": "Abrir círculo",
  "Your request is pending host approval.":
    "Tu solicitud está pendiente de aprobación.",
  "Request host approval": "Solicitar aprobación",
  "Accept invitation and join": "Aceptar la invitación y unirse",
  "Checking this invitation under your current account…":
    "Comprobando esta invitación con tu cuenta actual…",
  "Open joined circle": "Abrir el círculo al que te uniste",
  "Refresh invitation": "Actualizar invitación",
  "Google sign-in": "Inicio de sesión con Google",
  "Link Google sign-in": "Vincular el inicio de sesión con Google",
  "Verify Google for account deletion":
    "Verificar Google para eliminar la cuenta",
  "Continue with Google": "Continuar con Google",
  "Google sign-in availability could not be checked.":
    "No se pudo comprobar la disponibilidad del inicio de sesión con Google.",
  "Google could not open. Try again or use another sign-in method.":
    "No se pudo abrir Google. Inténtalo de nuevo o usa otro método de inicio de sesión.",
  "Google cancellation could not clear owned storage. Retry cancellation before changing sign-in methods.":
    "No se pudo limpiar el almacenamiento de Google al cancelar. Reintenta la cancelación antes de cambiar de método.",
  "Google sign-in is unavailable":
    "El inicio de sesión con Google no está disponible",
  " until the service is configured and ready":
    " hasta que el servicio esté configurado y listo",
  " right now": " en este momento",
  "Complete the secure Google handoff, or cancel. No accounts are linked by matching email.":
    "Completa la transferencia segura de Google o cancela. Las cuentas nunca se vinculan por coincidir el correo.",
  "Google account security could not be checked. No cached linking state is used.":
    "No se pudo comprobar la seguridad de Google. No se usa el estado de vinculación en caché.",
  "Checking Google account security…": "Comprobando la seguridad de Google…",
  "Refresh Google account security": "Actualizar la seguridad de Google",
  "Google sign-in is explicitly linked to this Circles account.":
    "El inicio de sesión con Google está vinculado explícitamente a esta cuenta de Circles.",
  "Google sign-in is not linked to this account.":
    "El inicio de sesión con Google no está vinculado a esta cuenta.",
  "Google linking status is unavailable.":
    "El estado de vinculación con Google no está disponible.",
  "Only a verified immutable Google identity and your current Circles account proof can link accounts. Matching email addresses never link accounts automatically.":
    "Solo una identidad verificada e inmutable de Google y la prueba de tu cuenta actual de Circles permiten vincularlas. La coincidencia de correos nunca vincula cuentas automáticamente.",
  "Google sign-in is unavailable until the service is enabled, configured and its private schema is ready.":
    "Google no estará disponible hasta que el servicio esté habilitado, configurado y su esquema privado esté listo.",
  "Deleting a Circles account does not delete your Google account. Google upstream account erasure is unavailable.":
    "Eliminar una cuenta de Circles no elimina tu cuenta de Google. No está disponible la eliminación de la cuenta en Google.",
  "Google work could not be cleared. Retry closing before changing sign-in methods.":
    "No se pudo limpiar la operación de Google. Reintenta cerrar antes de cambiar de método de inicio de sesión.",
  "Secure sign-in could not start. Retry clearing Google work first.":
    "No se pudo iniciar la sesión segura. Reintenta limpiar primero la operación de Google.",
  "Open safety review or retained circle evidence can block deletion. A blocked result leaves the account in place. Upstream erasure may remain pending or unavailable after local deletion.":
    "Una revisión de seguridad o pruebas retenidas pueden impedir la eliminación. Si se bloquea, la cuenta permanece. La eliminación en el proveedor puede seguir pendiente o no disponible después de la eliminación local.",
  "Email sign-in address (if different from your account email)":
    "Correo de inicio de sesión (si es distinto al correo de tu cuenta)",
  "Local account deletion completed, but receipt delivery or sign-out could not be confirmed. Save the private receipt below and finish secure sign-out; upstream erasure may remain pending.":
    "La eliminación local se completó, pero no se confirmó la entrega del recibo o el cierre de sesión. Guarda el recibo privado y termina el cierre seguro; la eliminación en el proveedor puede seguir pendiente.",
  "Local account deletion completed. Keep this private receipt to check upstream erasure; it is not a sign-in credential.":
    "La eliminación local se completó. Conserva este recibo privado para comprobar la eliminación en el proveedor; no sirve para iniciar sesión.",
  "Save private erasure receipt": "Guardar el recibo privado de eliminación",
  "Finish secure sign-out": "Terminar el cierre seguro de sesión",
  "The receipt could not be delivered. Keep it private and try again.":
    "No se pudo entregar el recibo. Mantenlo privado e inténtalo de nuevo.",
  "Finishing secure sign-out. Erasure receipts are never shown to a signed-in replacement account.":
    "Terminando el cierre seguro de sesión. Los recibos de eliminación nunca se muestran a otra cuenta con sesión iniciada.",
  "The receipt handoff could not be read. Use your saved receipt to check progress.":
    "No se pudo leer el recibo transferido. Usa el recibo guardado para comprobar el progreso.",
  "Erasure progress could not be checked. Keep this receipt and try again later.":
    "No se pudo comprobar el progreso. Conserva el recibo e inténtalo más tarde.",
  "The receipt could not be delivered. Keep this screen open and try saving it again.":
    "No se pudo entregar el recibo. Mantén abierta esta pantalla e intenta guardarlo de nuevo.",
  "Erasure receipt": "Recibo de eliminación",
  "Your deletion receipt": "Tu recibo de eliminación",
  "This capability reveals erasure progress only, never profile or account data. Keep it private. It is not a Circles sign-in credential.":
    "Este código solo permite ver el progreso de eliminación, nunca datos de perfil o cuenta. Mantenlo privado. No sirve para iniciar sesión en Circles.",
  "Check erasure progress": "Comprobar el progreso de eliminación",
  "Local account deletion completed.":
    "La eliminación local de la cuenta se completó.",
  "Supported upstream credential erasure is complete.":
    "La eliminación de credenciales en los proveedores compatibles se completó.",
  "Upstream credential erasure is pending. Keep this receipt to check or retry.":
    "La eliminación de credenciales en el proveedor está pendiente. Conserva el recibo para comprobarla o reintentarla.",
  "Upstream account erasure is unavailable. Local deletion does not delete a Google account or imply that every provider erased its records.":
    "La eliminación de la cuenta en el proveedor no está disponible. La eliminación local no elimina una cuenta de Google ni significa que todos los proveedores eliminaron sus registros.",
  "Save erasure receipt": "Guardar el recibo de eliminación",
  "Retry upstream erasure": "Reintentar la eliminación en el proveedor",
  "Your immutable date of birth is not resubmitted or changed. A configured provider must confirm verification before access is allowed.":
    "Tu fecha de nacimiento inmutable no se vuelve a enviar ni se cambia. Un proveedor configurado debe confirmar la verificación antes de permitir el acceso.",
  "Age verification could not be retried. Your account remains pending; try checking progress later.":
    "No se pudo reintentar la verificación de edad. La cuenta sigue pendiente; comprueba el progreso más tarde.",
  "Verification progress could not be checked. No cached result grants access.":
    "No se pudo comprobar el progreso de verificación. Un resultado en caché no concede acceso.",
  "Verification is pending. Provider configuration or availability may still be required.":
    "La verificación está pendiente. Puede que aún falte configurar o habilitar el proveedor.",
  "Verification confirmed. Refreshing account access…":
    "Verificación confirmada. Actualizando el acceso a la cuenta…",
  "Verification was not accepted. Account policy still applies.":
    "No se aceptó la verificación. Las políticas de cuenta siguen vigentes.",
  "No verification request is available yet.":
    "Aún no hay una solicitud de verificación disponible.",
  "Check age verification progress":
    "Comprobar el progreso de la verificación de edad",
  "Retry pending verification": "Reintentar la verificación pendiente",
  Expires: "Caduca",
  "uses maximum": "usos como máximo",
  Invitation: "Invitación",
  uses: "usos",
  "Invitation expires": "La invitación caduca",
  "Retry guidance:": "Indicaciones para reintentar:",
  "seconds.": "segundos.",
  "Type {name} to confirm circle deletion":
    "Escribe {name} para confirmar la eliminación del círculo",
  "Revoke invitation #{id}": "Revocar la invitación n.º {id}",
  "Revoke invitation #{id}? The link will stop admitting new members; existing membership is unchanged.":
    "¿Revocar la invitación n.º {id}? El enlace dejará de admitir miembros nuevos; las membresías existentes no cambiarán.",
};
export function featureText(
  value: string,
  params: Record<string, string | number> = {},
): string {
  let message = getLocale() === "es" ? (ES[value] ?? value) : value;
  for (const [key, replacement] of Object.entries(params))
    message = message.split(`{${key}}`).join(String(replacement));
  return message;
}
export const PROFILE_FEATURE_COPY_KEYS = Object.keys(ES);
