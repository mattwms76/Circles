import { useEffect } from "react";
import { DefaultFallback } from "@/components/error-boundary";
import { reportClientError } from "../lib/error-reporter";

/**
 * Expo Router renders this for a crash anywhere in the root segment, and passes it the error and a
 * retry function. The component in components/error-boundary is a class that takes children and a
 * fallback, so re-exporting it as the root boundary would render nothing and leave a blank screen.
 * This matches the router's contract and shows the same fallback the rest of the app uses.
 */
export function RootErrorBoundary({
  error,
  retry,
}: {
  error: Error;
  retry: () => void;
}) {
  useEffect(() => {
    reportClientError(error, { boundary: "root-route", fatal: true });
  }, [error]);

  return <DefaultFallback error={error} reset={retry} />;
}
