/**
 * Starter photographs that were already stored as absolute URLs. Readers still
 * accept those exact strings so existing rows remain valid. New writes use the
 * in-repo paths in TRUSTED_STARTER_MEDIA_PATHS. Do not add new remote hosts here.
 *
 * The historical host name is retained only so previously saved rows still match.
 */
export const LEGACY_STARTER_MEDIA_PATHS: Readonly<Record<string, string>> = {
  "https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/ZgGJzfWyY9fwJoZLPkvxrP.jpg":
    "/starter/mountains.jpg",
  "https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/zbRoFfVCeGtCAfdL7AfjC.jpg":
    "/starter/lake.jpg",
  "https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/VNHqQTYTLh8nDJ2u4aeb8i.jpeg":
    "/starter/coffee.jpeg",
  "https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/NUTTRxAHJdmYnRhkq42pfE.jpeg":
    "/starter/portrait-1.jpeg",
  "https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/8FZ5aYhFA4zqa3ZhJHqiJj.jpg":
    "/starter/portrait-2.jpg",
  "https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/gFnPS8tbb4u6WyHZo9Ax5c.jpg":
    "/starter/portrait-3.jpg",
  "https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/PdFjW97bZiC7Up8biFK6Fo.jpg":
    "/starter/portrait-4.jpg",
  "https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/bRVqsyasnfvtCASQLyRKfG.jpeg":
    "/starter/portrait-5.jpeg",
  "https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/hetf6jCCnRySviFFgCKUTf.jpg":
    "/starter/portrait-6.jpg",
};

export function rewriteLegacyStarterMediaUrl(value: string): string {
  return LEGACY_STARTER_MEDIA_PATHS[value] ?? value;
}
