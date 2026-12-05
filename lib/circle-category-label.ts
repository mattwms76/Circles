import { getLocale } from "./i18n";
import { circleCategoryLabel as existingLabel } from "./i18n/labels";
const NEW_LABELS: Record<string, { en: string; es: string }> = {
  Travel: { en: "Travel", es: "Viajes" },
  Books: { en: "Books", es: "Libros" },
  Gaming: { en: "Gaming", es: "Videojuegos" },
  Technology: { en: "Technology", es: "Tecnología" },
  Art: { en: "Art", es: "Arte" },
};
/** Stored values stay canonical English; existing seven labels keep their catalog authority. */
export function circleCategoryLabel(category: string): string {
  const added = NEW_LABELS[category];
  return added
    ? added[getLocale() === "es" ? "es" : "en"]
    : existingLabel(category);
}
