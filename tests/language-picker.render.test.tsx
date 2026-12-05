import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react-test-renderer";
import { LanguagePicker } from "../components/profile/language-picker";
import { LOCALES, setLocale, resetLocaleToDevice } from "../lib/i18n";
import { allText, byProp, press, renderTree } from "./helpers/render-tree";
vi.mock("react-native", () => ({ View: "View" }));
vi.mock("../components/circles-ui", () => ({
  Button: ({ title, ...props }: { title: string }) => (
    <button title={title} {...props}>
      {title}
    </button>
  ),
  T: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));
vi.mock("../components/status-message", () => ({
  StatusMessage: ({ message }: { message: string }) => <span>{message}</span>,
}));
afterEach(() => {
  act(() => setLocale("en"));
  vi.unstubAllGlobals();
});
describe("registry language picker", () => {
  it("offers every registered locale, changes in place, and returns to device language", async () => {
    vi.stubGlobal("navigator", { languages: ["en-GB"] });
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key),
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
    });
    const renderer = await renderTree(<LanguagePicker />);
    await press(byProp(renderer, "title", "Language: English")[0]);
    for (const definition of Object.values(LOCALES))
      expect(allText(renderer)).toContain(definition.nativeName);
    await press(byProp(renderer, "title", "Español")[0]);
    expect(allText(renderer)).toContain("Elegir idioma");
    expect(allText(renderer)).toContain("Idioma: Español");
    await press(byProp(renderer, "title", "Usar idioma del dispositivo")[0]);
    expect(allText(renderer)).toContain("Using device language: English");
    expect(store.size).toBe(0);
    await act(async () => {
      renderer.unmount();
      await resetLocaleToDevice();
    });
  });
});
