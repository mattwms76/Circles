import { t } from "./i18n";

/** Phase-local copy only; the final integrator merges these into the shared chat catalog. */
export const DESIGN_D3_MESSAGES = {
  send: ["Send", "Enviar"],
  retry: ["Retry", "Reintentar"],
  sending: ["Sending…", "Enviando…"],
  preparing: ["Preparing attachment…", "Preparando el archivo adjunto…"],
  uploading: ["Uploading…", "Subiendo…"],
  jumpLatest: ["Jump to latest", "Ir a los mensajes más recientes"],
  newMessages: [
    "New messages · Jump to latest",
    "Mensajes nuevos · Ir a los más recientes",
  ],
  requestDecisions: [
    "Accept opens a private chat. Decline is silent: the sender is not notified.",
    "Aceptar abre un chat privado. Rechazar es silencioso: no se avisa al remitente.",
  ],
  viewProfile: ["View profile", "Ver perfil"],
  viewSenderProfile: ["View profile of {name}", "Ver el perfil de {name}"],
} as const;

export function d3Copy(
  key: keyof typeof DESIGN_D3_MESSAGES,
  values: Record<string, string | number> = {},
) {
  switch (key) {
    case "send":
      return t("chat.d3Send");
    case "retry":
      return t("chat.d3Retry");
    case "sending":
      return t("chat.d3Sending");
    case "preparing":
      return t("chat.d3Preparing");
    case "uploading":
      return t("chat.d3Uploading");
    case "jumpLatest":
      return t("chat.d3JumpLatest");
    case "newMessages":
      return t("chat.d3NewMessages");
    case "requestDecisions":
      return t("chat.d3RequestDecisions");
    case "viewProfile":
      return t("chat.d3ViewProfile");
    case "viewSenderProfile":
      return t("chat.d3ViewSenderProfile", { name: values.name ?? "{name}" });
  }
}
