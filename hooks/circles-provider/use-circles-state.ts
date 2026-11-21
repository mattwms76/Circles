import { useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { trpc } from "@/lib/trpc";
import { credentialAdmission } from "../../lib/credential-admission";
import { usePathname, useRouter } from "expo-router";
import { type ClientLogoutRecovery } from "@/lib/client-session";
import { GlobalNotice, currentWindowWidth } from "./shared";
import type { CirclesProviderProps } from "./shared";

export function useCirclesState(props: CirclesProviderProps) {
  const { children, queryClient, resetProtectedNavigation } = props;
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const auth = trpc.auth.me.useQuery(undefined, {
    refetchInterval: 15000,
    retry: false,
  });
  const utils = trpc.useUtils();
  const [login, setLogin] = useState(false);
  const [notice, setNotice] = useState<GlobalNotice | null>(null);
  const [logoutPending, setLogoutPending] = useState(false);
  const [storedLogoutRecovery, setLogoutRecovery] =
    useState<ClientLogoutRecovery | null>(null);
  const [credentialAdmissionSnapshot, setCredentialAdmissionSnapshot] =
    useState(() => credentialAdmission.getSnapshot());
  const [windowWidth, setWindowWidth] = useState(currentWindowWidth);

  return {
    auth,
    children,
    credentialAdmissionSnapshot,
    insets,
    login,
    logoutPending,
    notice,
    pathname,
    queryClient,
    resetProtectedNavigation,
    router,
    setCredentialAdmissionSnapshot,
    setLogin,
    setLogoutPending,
    setLogoutRecovery,
    setNotice,
    setWindowWidth,
    storedLogoutRecovery,
    utils,
    windowWidth,
  };
}
