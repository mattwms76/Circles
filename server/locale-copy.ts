import {
  LOCALE_HEADER,
  productionLocale,
  type ProductionLocale,
} from "../shared/locale";
import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from "../shared/const";
export const SERVER_COPY = {
  en: {
    push: "Open Circles to check for updates.",
    unavailable:
      "Circles is temporarily unavailable. Please try again in a moment.",
    unexpected: "The service is temporarily unavailable.",
    unauthorized: UNAUTHED_ERR_MSG,
    forbidden: NOT_ADMIN_ERR_MSG,
  },
  es: {
    push: "Abre Circles para consultar las novedades.",
    unavailable:
      "Circles no está disponible temporalmente. Inténtalo de nuevo en unos momentos.",
    unexpected: "El servicio no está disponible temporalmente.",
    unauthorized: "Inicia sesión (10001)",
    forbidden: "No tienes el permiso necesario (10002)",
  },
} as const;
export function requestLocale(
  headers: Record<string, unknown> | undefined,
): ProductionLocale {
  return productionLocale(headers?.[LOCALE_HEADER]);
}
/** Only fixed generic messages are replaced. Stable auth/business codes stay intact. */
export function genericApiMessage(
  message: string,
  locale: ProductionLocale,
): string {
  for (const key of [
    "unavailable",
    "unexpected",
    "unauthorized",
    "forbidden",
  ] as const) {
    if (message === SERVER_COPY.en[key]) return SERVER_COPY[locale][key];
  }
  return message;
}
export function genericPushCopy(locale: unknown): {
  title: string;
  body: string;
} {
  return { title: "Circles", body: SERVER_COPY[productionLocale(locale)].push };
}
