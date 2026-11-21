import { useCirclesProvider } from "./circles-provider/use-circles-provider";
import { CirclesProviderView } from "../components/circles-provider/circles-provider-view";
import type { CirclesProviderProps } from "./circles-provider/shared";

export { useCircles } from "./circles-context-core";

export function CirclesProvider(props: CirclesProviderProps) {
  const composer = useCirclesProvider(props);
  return <CirclesProviderView {...composer} />;
}
