/** Ein Menüeintrag. Die Spikes liefern pro Frame den aktuellen Zustand; Darstellung (Handgelenk in XR, Buttons am Desktop) ist getrennt. */
export type MenuItem =
  | { id: string; kind: 'button'; label: string; enabled?: boolean; onPress: () => void }
  | { id: string; kind: 'toggle'; label: string; value: boolean; onPress: () => void }
  | { id: string; kind: 'cycle'; label: string; value: string; onPress: () => void }
  | { id: string; kind: 'stepper'; label: string; value: string; onMinus: () => void; onPlus: () => void };

/** Welcher Teil eines Eintrags wurde getroffen (Stepper hat − und +). */
export type MenuPart = 'main' | 'minus' | 'plus';

/** Eintrag auslösen. Gibt false zurück, wenn der Eintrag deaktiviert ist oder der Teil nicht passt. */
export function activate(item: MenuItem, part: MenuPart = 'main'): boolean {
  switch (item.kind) {
    case 'button': if (item.enabled === false) return false; item.onPress(); return true;
    case 'toggle': case 'cycle': item.onPress(); return true;
    case 'stepper':
      if (part === 'minus') { item.onMinus(); return true; }
      if (part === 'plus') { item.onPlus(); return true; }
      return false;
  }
}
