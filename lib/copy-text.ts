import * as Clipboard from "expo-clipboard";

/** Puts text on the system clipboard. Resolves false when the platform refuses. */
export async function copyText(value: string): Promise<boolean> {
  try {
    return await Clipboard.setStringAsync(value);
  } catch {
    return false;
  }
}
