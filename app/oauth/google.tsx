import { GoogleCallbackScreen } from "../../components/google-callback-coordinator";
import { useLocale } from "../../lib/i18n/use-locale";

export default function GoogleCallbackRoute() {
  useLocale();
  return <GoogleCallbackScreen />;
}
