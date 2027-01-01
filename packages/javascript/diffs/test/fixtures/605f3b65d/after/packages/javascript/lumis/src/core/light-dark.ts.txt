/**
 * A `light-dark()` declaration after a plain one holding the light color, which
 * a browser without the function keeps when it drops the second. The light color
 * is also what `light-dark()` gives on a page that sets no `color-scheme`.
 */
export function lightDark(property: string, light: string, dark: string): string {
  return `${property}: ${light}; ${property}: light-dark(${light}, ${dark});`;
}
