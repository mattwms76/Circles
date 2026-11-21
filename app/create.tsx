import { useLocalSearchParams } from "expo-router";

import { useCircles } from "@/hooks/circles-context";

import { useCreateComposer } from "../hooks/create/use-create-composer";
import { CreateScreenView } from "../components/create/create-screen-view";

export default function CreateScreen() {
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
