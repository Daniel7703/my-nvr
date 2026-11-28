import type { WidgetProps } from "@rjsf/utils";

/**
 * Resolve the i18n namespace the polish widget reads its copy from. Screens
 * that reuse the widget can point at their own namespace; settings is the
 * default owner of the activity prompt copy.
 */
export function resolvePolishNamespace(
  options: WidgetProps["options"],
): string {
  return typeof options.polishI18nNamespace === "string" &&
    options.polishI18nNamespace
    ? options.polishI18nNamespace
    : "views/settings";
}
