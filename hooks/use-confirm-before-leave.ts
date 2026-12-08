import { usePreventRemove } from "expo-router";
import { useState } from "react";

import { confirmAction } from "../lib/confirm-action";

type LeaveCopy = { title: string; message: string; confirmLabel: string };

/**
 * Asks before a back gesture or tab switch discards in-progress work.
 * `allowLeave` lets the screen's own success navigation through without a prompt.
 */
export function useConfirmBeforeLeave(
  when: boolean,
  copy: LeaveCopy,
  beforeLeave?: () => void,
) {
  const [released, setReleased] = useState(false);

  const disablePrevention = usePreventRemove(
    when && !released,
    ({ repeat }) => {
      const { title, message, confirmLabel } = copy;
      void confirmAction(title, message, confirmLabel).then((confirmed) => {
        if (!confirmed) return;
        beforeLeave?.();
        setReleased(true);
        repeat();
      });
    },
  );

  return {
    allowLeave: () => {
      setReleased(true);
      disablePrevention();
    },
  };
}
