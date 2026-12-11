import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

/**
 * Writes the export to a cache file and shares that file on iOS and Android, so large exports
 * are not squeezed into a text message. Falls back to false when sharing is unavailable so the
 * caller can share the JSON text instead.
 */
export async function shareExportFile(
  name: string,
  json: string,
): Promise<boolean> {
  let file: File | null = null;
  let created = false;
  try {
    if (!(await Sharing.isAvailableAsync())) return false;
    file = new File(Paths.cache, name);
    if (file.exists) file.delete();
    file.create();
    created = true;
    file.write(json);
    await Sharing.shareAsync(file.uri, {
      mimeType: "application/json",
      dialogTitle: name,
      UTI: "public.json",
    });
    return true;
  } catch {
    return false;
  } finally {
    if (file && (created || file.exists)) {
      try {
        file.delete();
      } catch {
        // Best-effort cache cleanup after sharing finishes or fails.
      }
    }
  }
}
