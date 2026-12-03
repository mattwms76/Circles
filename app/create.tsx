import { useLocalSearchParams } from "expo-router";

import { useCircles } from "@/hooks/circles-context";

import { useCreateComposer } from "../hooks/create/use-create-composer";
import { CreateScreenView } from "../components/create/create-screen-view";
import { useLocale } from "../lib/i18n/use-locale";

export default function CreateScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
  const { user } = useCircles();
  const params = useLocalSearchParams();
  const routeKey = JSON.stringify([params.mode, params.circleId, params.intro]);
  return (
    <CreateScreenForAccount key={`${user?.id ?? "anonymous"}:${routeKey}`} />
  );
}

function CreateScreenForAccount() {
  const composer = useCreateComposer();
  return <CreateScreenView {...composer} />;
}
