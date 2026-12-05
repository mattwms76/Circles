import { Platform, Share } from "react-native";

/** Never invoke delivery until the initiating actor, credential and mount still match. */
export async function deliverAccountData(
  json: string,
  name: string,
): Promise<void> {
  if (Platform.OS === "web" && typeof document !== "undefined") {
    const url = URL.createObjectURL(
      new Blob([json], { type: "application/json" }),
    );
    try {
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      URL.revokeObjectURL(url);
    }
    return;
  }
  await Share.share({ title: name, message: json });
}
