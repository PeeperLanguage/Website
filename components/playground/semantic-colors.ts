import type { ThemeRegistrationResolved } from 'shiki';

/** The token types the checker names (`tokens` in `crates/driver/browser`), as Monaco's legend. */
export const TOKEN_TYPES = [
  'namespace',
  'type',
  'struct',
  'interface',
  'enum',
  'typeParameter',
  'function',
  'method',
  'property',
  'parameter',
  'variable',
];

/** The one modifier: a constant is a `readonly` variable. */
export const TOKEN_MODIFIERS = ['readonly'];

/**
 * Each token type, with its modifier, and the TextMate scope whose color a theme gives it, so that
 * a name the checker knows is drawn as the theme draws that kind of name: no color is added. A
 * variable has none, and is drawn plain, as the grammar draws it.
 */
const SCOPE_OF: Record<string, string> = {
  namespace: 'entity.name.namespace',
  type: 'support.type.primitive', // a built-in type, or an alias
  struct: 'entity.name.type',
  interface: 'entity.name.type',
  enum: 'entity.name.type',
  typeParameter: 'entity.name.type',
  function: 'entity.name.function',
  method: 'entity.name.function',
  property: 'variable.other.member',
  parameter: 'variable.parameter',
  'variable.readonly': 'constant.other',
};

type Style = { foreground?: string; fontStyle?: string };

/** The style `theme` gives `scope`, by its most specific selector, the later of equals, as TextMate picks. */
function styleOf(theme: ThemeRegistrationResolved, scope: string): Style | undefined {
  let found: Style | undefined;
  let length = 0;
  for (const { scope: selectors, settings } of theme.settings) {
    if (!settings?.foreground) continue;
    for (const selector of [selectors ?? []].flat().flatMap((each) => each.split(','))) {
      const name = selector.trim();
      // A selector by what holds the name (`meta.x name`) is about places a token type has none of.
      if (!name || name.includes(' ')) continue;
      if ((scope === name || scope.startsWith(`${name}.`)) && name.length >= length) {
        found = settings;
        length = name.length;
      }
    }
  }
  return found;
}

/**
 * Theme rules, as `tokenColors`, that draw each token type as `theme` draws its TextMate scope
 * (`SCOPE_OF`). Monaco draws a token whose type no rule names in the plain text color, which is
 * how a theme with no color for that scope draws it too.
 */
export function semanticRules(theme: ThemeRegistrationResolved) {
  return Object.entries(SCOPE_OF).flatMap(([token, scope]) => {
    const style = styleOf(theme, scope);
    if (!style) return [];
    const { foreground, fontStyle } = style;
    return [{ scope: token, settings: { foreground, fontStyle } }];
  });
}
