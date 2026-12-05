import { t } from "./i18n";

/** Phase-local scaffold; merge these exact bilingual entries into the shared catalog at integration. */
export const DESIGN_D6_MESSAGES = {
  passwordLabel: ["Current password", "Contraseña actual"],
  passwordHelper: [
    "Enter the current password for this account’s linked email sign-in. Your password stays hidden.",
    "Introduce la contraseña actual del acceso por correo vinculado a esta cuenta. Tu contraseña permanece oculta.",
  ],
  emailLabel: ["Confirm your account email", "Confirma el correo de tu cuenta"],
  emailHelper: [
    "Retype this account’s email to confirm ownership. This is not a password and stays visible.",
    "Vuelve a escribir el correo de esta cuenta para confirmar que te pertenece. No es una contraseña y permanece visible.",
  ],
  signInEmailLabel: [
    "Email sign-in address (if different from your account email)",
    "Correo de acceso (si es distinto del correo de tu cuenta)",
  ],
  googleHelper: [
    "This account is linked to Google. Verify with Google before deleting; email or password cannot replace that verification.",
    "Esta cuenta está vinculada a Google. Verifica con Google antes de eliminarla; el correo o la contraseña no sustituyen esa verificación.",
  ],
  googleProofMissing: [
    "Verify with Google, then return to this screen to confirm deletion.",
    "Verifica con Google y vuelve a esta pantalla para confirmar la eliminación.",
  ],
  methodUnavailable: [
    "We couldn’t confirm the required sign-in proof. Deletion is paused. Choose Refresh sign-in details; your entry is still here.",
    "No pudimos confirmar la prueba de acceso necesaria. La eliminación está en pausa. Elige Actualizar datos de acceso; lo que escribiste sigue aquí.",
  ],
  refreshProof: ["Refresh sign-in details", "Actualizar datos de acceso"],
  cancelProofError: [
    "Your typed proof was cleared, but Google verification could not be cleared. Keep this screen open and choose Cancel again.",
    "Se borró la prueba que escribiste, pero no se pudo borrar la verificación de Google. Mantén esta pantalla abierta y vuelve a elegir Cancelar.",
  ],
  removeMemberTitle: [
    "Remove {name} ({identity})?",
    "¿Eliminar a {name} ({identity})?",
  ],
  memberIdentity: ["Member #{id}", "Miembro n.º {id}"],
  removeMemberConsequence: [
    "Their membership and circle access will end. Where circle bans are supported, removal also prevents rejoining until a manager lifts the ban. Without bans support, they may join or request again. Lifting a ban does not restore membership; they must join or request again.",
    "Perderá su membresía y el acceso al círculo. Cuando se admiten bloqueos de círculo, la eliminación también impide volver a unirse hasta que un administrador levante el bloqueo. Sin esa función, puede volver a unirse o enviar una solicitud. Levantar el bloqueo no restaura la membresía; debe volver a unirse o solicitarlo.",
  ],
  appealRestored: [
    "The removal was overturned. The content is available to you again. The case remains on record.",
    "La eliminación se revocó. El contenido vuelve a estar disponible para ti. El caso permanece registrado.",
  ],
  appealUnavailable: [
    "The removal was overturned on the record, but the content remains unavailable to you. The case remains on record.",
    "La eliminación se revocó en el registro, pero el contenido sigue sin estar disponible para ti. El caso permanece registrado.",
  ],
  appealPurged: [
    "The removal was overturned on the record. The content was permanently deleted and cannot be restored from this case. The case remains on record.",
    "La eliminación se revocó en el registro. El contenido se eliminó de forma permanente y no puede restaurarse desde este caso. El caso permanece registrado.",
  ],
  appealUnknown: [
    "The removal was overturned. The case remains on record.",
    "La eliminación se revocó. El caso permanece registrado.",
  ],
  appealLimit: [
    "{count}/{max} Unicode code points after trimming outer whitespace. Maximum {max}.",
    "{count}/{max} puntos de código Unicode tras quitar los espacios de los extremos. Máximo: {max}.",
  ],
  appealShorten: [
    "Shorten your text by {excess} code points to stay within the {max}-code-point limit. Your draft has not been cut.",
    "Acorta el texto en {excess} puntos de código para respetar el límite de {max}. Tu borrador no se ha recortado.",
  ],
  authorAppealError: [
    "We couldn’t send your appeal. Your draft is still here. Check your connection, then choose Appeal this removal to retry.",
    "No pudimos enviar tu apelación. Tu borrador sigue aquí. Comprueba tu conexión y elige Apelar esta eliminación para reintentarlo.",
  ],
  moderatorAppealError: [
    "We couldn’t record your appeal decision. Your note is still here. Check your connection, then retry your decision.",
    "No pudimos registrar tu decisión sobre la apelación. Tu nota sigue aquí. Comprueba tu conexión y vuelve a intentar la decisión.",
  ],
  caseIdentity: ["Case #{id}", "Caso n.º {id}"],
  endUpdates: ["End of your updates", "Fin de tus novedades"],
} as const;

export function d6Copy(
  key: keyof typeof DESIGN_D6_MESSAGES,
  args: Record<string, string | number> = {},
): string {
  switch (key) {
    case "passwordLabel":
      return t("account.d6PasswordLabel");
    case "passwordHelper":
      return t("account.d6PasswordHelper");
    case "emailLabel":
      return t("account.d6EmailLabel");
    case "emailHelper":
      return t("account.d6EmailHelper");
    case "signInEmailLabel":
      return t("account.d6SignInEmailLabel");
    case "googleHelper":
      return t("account.d6GoogleHelper");
    case "googleProofMissing":
      return t("account.d6GoogleProofMissing");
    case "methodUnavailable":
      return t("account.d6MethodUnavailable");
    case "refreshProof":
      return t("account.d6RefreshProof");
    case "cancelProofError":
      return t("account.d6CancelProofError");
    case "removeMemberTitle":
      return t("circle.d6RemoveMemberTitle", {
        identity: args.identity ?? "{identity}",
        name: args.name ?? "{name}",
      });
    case "memberIdentity":
      return t("circle.d6MemberIdentity", { id: args.id ?? "{id}" });
    case "removeMemberConsequence":
      return t("circle.d6RemoveMemberConsequence");
    case "appealRestored":
      return t("moderation.d6AppealRestored");
    case "appealUnavailable":
      return t("moderation.d6AppealUnavailable");
    case "appealPurged":
      return t("moderation.d6AppealPurged");
    case "appealUnknown":
      return t("moderation.d6AppealUnknown");
    case "appealLimit":
      return t("moderation.d6AppealLimit", {
        count: Number(args.count ?? 0),
        max: args.max ?? "{max}",
      });
    case "appealShorten":
      return t("moderation.d6AppealShorten", {
        excess: args.excess ?? "{excess}",
        max: args.max ?? "{max}",
      });
    case "authorAppealError":
      return t("activity.d6AuthorAppealError");
    case "moderatorAppealError":
      return t("moderation.d6ModeratorAppealError");
    case "caseIdentity":
      return t("moderation.d6CaseIdentity", { id: args.id ?? "{id}" });
    case "endUpdates":
      return t("activity.d6EndUpdates");
  }
}

/** Relocalize only exact fixed D6 statuses retained in state; never translate user text. */
export function localizeD6Status(message: string | null): string | null {
  if (!message) return message;
  for (const key of Object.keys(
    DESIGN_D6_MESSAGES,
  ) as (keyof typeof DESIGN_D6_MESSAGES)[]) {
    const pair = DESIGN_D6_MESSAGES[key];
    if (pair.some((value) => value === message)) return d6Copy(key);
  }
  return message;
}
