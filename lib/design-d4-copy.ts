import { t } from "./i18n";

/** Phase-local copy; final catalog assembly belongs to D5/the integrator. */
export const DESIGN_D4_MESSAGES = {
  seeAllPeople: ["See all people", "Ver todas las personas"],
  firstMoment: ["Share your first moment", "Comparte tu primer momento"],
  feedEnd: ["End of these moments", "Fin de estos momentos"],
  guestInvitation: [
    "Sign in to share your own moments",
    "Inicia sesión para compartir tus propios momentos",
  ],
  readMore: ["Read more", "Leer más"],
  showLess: ["Show less", "Mostrar menos"],
  captionMore: [
    "Read the full caption by {name}",
    "Leer el texto completo de {name}",
  ],
  captionLess: [
    "Show less of the caption by {name}",
    "Mostrar menos del texto de {name}",
  ],
  noCircleMatches: [
    "No circles match these filters",
    "Ningún círculo coincide con estos filtros",
  ],
  yourCircleMatches: [
    "Your circles are still yours. Clear search and category to see them again.",
    "Tus círculos siguen siendo tuyos. Borra la búsqueda y la categoría para volver a verlos.",
  ],
  circleMatches: [
    "Clear search and category to explore circles again.",
    "Borra la búsqueda y la categoría para volver a explorar círculos.",
  ],
  clearCircleFilters: [
    "Clear search and category",
    "Borrar búsqueda y categoría",
  ],
  openMoment: ["Open moment", "Abrir momento"],
  openResponse: [
    "Open response #{id} by {name} (@{handle})",
    "Abrir respuesta n.º {id} de {name} (@{handle})",
  ],
  viewResponses: ["View responses", "Ver respuestas"],
  closeResponses: ["Close responses", "Cerrar respuestas"],
  closeMoment: ["Close moment", "Cerrar momento"],
  responsePhoto: ["Photo response #{id}", "Respuesta con foto n.º {id}"],
  responseVideo: ["Video response #{id}", "Respuesta con vídeo n.º {id}"],
  responseText: ["Moment response #{id}", "Respuesta con momento n.º {id}"],
  responsesLoading: [
    "Loading response authors and moments…",
    "Cargando autores y momentos de las respuestas…",
  ],
  responsesError: [
    "We couldn’t load these responses. Try again to refresh their access and content.",
    "No pudimos cargar estas respuestas. Reintenta para actualizar su acceso y contenido.",
  ],
  responsesRetry: ["Retry loading responses", "Reintentar cargar respuestas"],
  loadResponseMoments: [
    "Load more circle moments",
    "Cargar más momentos del círculo",
  ],
  responseUnavailable: [
    "Response #{id} is not available in the loaded moments.",
    "La respuesta n.º {id} no está disponible entre los momentos cargados.",
  ],
} as const;

export function d4Copy(
  key: keyof typeof DESIGN_D4_MESSAGES,
  values: Record<string, string | number> = {},
): string {
  switch (key) {
    case "seeAllPeople":
      return t("discover.d4SeeAllPeople");
    case "firstMoment":
      return t("feed.d4FirstMoment");
    case "feedEnd":
      return t("feed.d4FeedEnd");
    case "guestInvitation":
      return t("feed.d4GuestInvitation");
    case "readMore":
      return t("feed.d4ReadMore");
    case "showLess":
      return t("feed.d4ShowLess");
    case "captionMore":
      return t("feed.d4CaptionMore", { name: values.name ?? "{name}" });
    case "captionLess":
      return t("feed.d4CaptionLess", { name: values.name ?? "{name}" });
    case "noCircleMatches":
      return t("circle.d4NoCircleMatches");
    case "yourCircleMatches":
      return t("circle.d4YourCircleMatches");
    case "circleMatches":
      return t("circle.d4CircleMatches");
    case "clearCircleFilters":
      return t("circle.d4ClearCircleFilters");
    case "openMoment":
      return t("circle.d4OpenMoment");
    case "openResponse":
      return t("circle.d4OpenResponse", {
        handle: values.handle ?? "{handle}",
        id: values.id ?? "{id}",
        name: values.name ?? "{name}",
      });
    case "viewResponses":
      return t("circle.d4ViewResponses");
    case "closeResponses":
      return t("circle.d4CloseResponses");
    case "closeMoment":
      return t("circle.d4CloseMoment");
    case "responsePhoto":
      return t("circle.d4ResponsePhoto", { id: values.id ?? "{id}" });
    case "responseVideo":
      return t("circle.d4ResponseVideo", { id: values.id ?? "{id}" });
    case "responseText":
      return t("circle.d4ResponseText", { id: values.id ?? "{id}" });
    case "responsesLoading":
      return t("circle.d4ResponsesLoading");
    case "responsesError":
      return t("circle.d4ResponsesError");
    case "responsesRetry":
      return t("circle.d4ResponsesRetry");
    case "loadResponseMoments":
      return t("circle.d4LoadResponseMoments");
    case "responseUnavailable":
      return t("circle.d4ResponseUnavailable", { id: values.id ?? "{id}" });
  }
}
