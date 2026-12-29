export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

/** "Mod+Shift+Z" as this platform writes it. */
export function keyLabel(combo: string): string {
  if (!isMac) return combo.replace("Mod", "Ctrl");
  return combo.replace("Mod", "⌘").replace("Shift", "⇧").replace("Alt", "⌥").replace(/\+(?=.)/g, "");
}
