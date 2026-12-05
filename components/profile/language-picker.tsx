import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import { Button, T } from "../circles-ui";
import { StatusMessage } from "../status-message";
import {
  getLocalePreference,
  LOCALES,
  saveLocaleChoice,
  subscribeLocale,
  t,
  resetLocaleToDevice,
} from "../../lib/i18n";
import { localeStatus, type ShippedLocale } from "../../lib/i18n/locales";
import { useLocale } from "../../lib/i18n/use-locale";

export function LanguagePicker({ inline = false }: { inline?: boolean }) {
  const locale = useLocale();
  const preference = useSyncExternalStore(
    subscribeLocale,
    getLocalePreference,
    getLocalePreference,
  );
  const [expanded, setExpanded] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const generation = useRef(0);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current += 1;
    };
  }, []);
  const save = (operation: () => Promise<boolean>) => {
    const ownGeneration = ++generation.current;
    setSaveFailed(false);
    void operation().then((saved) => {
      if (mounted.current && ownGeneration === generation.current)
        setSaveFailed(!saved);
    });
  };
  const language = locale === "en-XA" ? locale : LOCALES[locale].nativeName;
  return (
    <View style={{ width: "100%", gap: 8 }}>
      {!inline && (
        <Button
          expanded={expanded}
          title={t("profile.switchLanguage", { language })}
          secondary
          onPress={() => setExpanded((value) => !value)}
        />
      )}
      {(inline || expanded) && (
        <View style={{ gap: 8 }}>
          <T>{t("profile.chooseLanguage")}</T>
          {(Object.keys(LOCALES) as ShippedLocale[]).map((tag) => {
            const name = LOCALES[tag].nativeName;
            const label =
              localeStatus(tag) === "beta"
                ? t("profile.languageBeta", { language: name })
                : name;
            return (
              <Button
                key={tag}
                title={label}
                secondary={preference !== tag}
                onPress={() => save(() => saveLocaleChoice(tag))}
              />
            );
          })}
          <Button
            title={t("profile.useDeviceLanguage")}
            secondary
            onPress={() => save(resetLocaleToDevice)}
          />
          {preference === null && (
            <T>{t("profile.deviceLanguageActive", { language })}</T>
          )}
          {saveFailed && (
            <StatusMessage
              tone="error"
              message={t("profile.languageSaveFailed")}
            />
          )}
        </View>
      )}
    </View>
  );
}
