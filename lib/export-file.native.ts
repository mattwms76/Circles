import { File, Paths } from "expo-file-system";
import { Platform, Share } from "react-native";

/**
 * Writes the export to a cache file and shares that file, so large exports are not squeezed into
 * a text message. iOS shares the file itself; Android's share sheet has no file option in React
 * Native's Share, so it returns false and the caller shares the text instead.
 */
export async function shareExportFile(
  name: string,
  json: string,
): Promise<boolean> {
  if (Platform.OS !== "ios") return false;
  try {
    const file = new File(Paths.cache, name);
    if (file.exists) file.delete();
    file.create();
    file.write(json);
    await Share.share({ url: file.uri, title: name });
    return true;
  } catch {
    return false;
  }
}
