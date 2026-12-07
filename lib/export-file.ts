/**
 * Offers the export as a real file where the platform can. Returns false when it cannot, so the
 * caller falls back to sharing the text. This default is for the web, which downloads instead.
 */
export async function shareExportFile(
  _name: string,
  _json: string,
): Promise<boolean> {
  return false;
}
