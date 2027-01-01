/** Starts the class of every token. The rest is the scope, as in Lumis's `l-` classes. */
const TOKEN_CLASS = "ldf-t-";

export const TOKEN_SELECTOR = `[class^="${TOKEN_CLASS}"]`;

export function tokenClass(scope: string): string {
  return `${TOKEN_CLASS}${scope.replaceAll(".", "-")}`;
}

/** The scope in a token's class. No scope has a hyphen, so each one was a dot. */
export function scopeOf(token: Element): string {
  return token.className.slice(TOKEN_CLASS.length).replaceAll("-", ".");
}
