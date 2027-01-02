import type { HighlightEvent } from "@lumis-sh/lumis";

/** The blocks of Unicode with letters and digits that a browser draws from right to left. */
const RIGHT_TO_LEFT =
  /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;

export function hasRightToLeft(text: string): boolean {
  return RIGHT_TO_LEFT.test(text);
}

/** Tokens with sentences in them. What they hold has the order of any other text. */
const PROSE = /^(?:comment|markup)(?:\.|$)/u;

/** Parts of a sentence or of a string, which stay with the words around them. */
const PART = /^(?:markup(?:\.|$)|string\.escape$)/u;

/** Code between two ends of tokens. */
interface Stretch {
  isRightToLeft: boolean;
}

interface Token extends Stretch {
  /** The code in front of it, up to the end of another token. */
  before: Stretch;
  after: Stretch;
  /** The token that ends where it starts. */
  touched: Stretch | null;
}

/** An open token, or the part of one between two marks that cut it. */
interface Piece {
  /** The event that starts it. */
  index: number;
  scope: string;
  /** Whether the tokens in it are part of a sentence. */
  isProse: boolean;
  /** Whether it has its own place on the line. */
  isOrdered: boolean;
  token: Token;
  isStart: boolean;
  isEnd: boolean;
  /** The code in it at its end. */
  inside: Stretch;
}

/**
 * Finds the tokens that a browser would draw in the wrong place, by the index of the event that
 * starts them. Hebrew and Arabic words on both sides of an operator change places, and so does a
 * number behind one. The words say what the CSS does about it:
 *
 * - `apart` gives a token an order of its own, in which a bracket makes no pair with one in the code
 *   around it. All parts of a token that a mark cuts are in it together, so a sentence stays one.
 * - `start` and `end` put U+200E at that end of a token, for words beside it that have no token.
 */
export function findTokenOrder<T>(
  source: string,
  events: readonly HighlightEvent<T>[],
): ReadonlyMap<number, string> {
  if (!hasRightToLeft(source)) return new Map();
  const bytes = new TextEncoder().encode(source);
  const decoder = new TextDecoder();
  const walk = new Walk();
  for (const [index, event] of events.entries()) {
    if (event.type === "start") walk.open(index, event.scope);
    else if (event.type === "end") walk.close();
    else if (event.type === "source") {
      walk.read(hasRightToLeft(decoder.decode(bytes.subarray(event.start, event.end))));
    } else walk.isAtMark = true;
  }
  return walk.order();
}

class Walk {
  /** Whether a mark starts or ends behind the last code. */
  isAtMark = false;
  readonly #ordered: Piece[] = [];
  readonly #opened: Piece[] = [];
  /** What closed behind the last code, by depth. */
  readonly #closed = new Map<number, Piece>();
  #stretch: Stretch = { isRightToLeft: false };
  #touched: Stretch | null = null;

  open(index: number, scope: string): void {
    const isInProse = this.#opened.at(-1)?.isProse === true;
    const cut = this.#cutPiece(scope);
    const before = this.#stretch;
    const piece: Piece = {
      index,
      isProse: isInProse || PROSE.test(scope),
      isOrdered: !isInProse && !PART.test(scope),
      scope,
      token: cut?.token ?? this.#newToken(),
      isStart: cut == null,
      isEnd: true,
      inside: before,
    };
    if (cut != null) {
      cut.isEnd = false;
      this.#stretch = cut.inside;
    } else if (piece.isOrdered) {
      this.#stretch = { isRightToLeft: false };
    }
    this.#opened.push(piece);
    if (piece.isOrdered) this.#ordered.push(piece);
  }

  /** The part in front of the mark here, when the token with this scope goes on behind it. */
  #cutPiece(scope: string): Piece | null {
    const closed = this.isAtMark ? this.#closed.get(this.#opened.length) : null;
    return closed?.scope === scope ? closed : null;
  }

  #newToken(): Token {
    const before = this.#stretch;
    return { isRightToLeft: false, before, after: before, touched: this.#touched };
  }

  close(): void {
    const piece = this.#opened.pop();
    if (piece == null) return;
    piece.inside = this.#stretch;
    if (piece.isOrdered) {
      this.#stretch = { isRightToLeft: false };
      this.#touched = piece.token;
    }
    piece.token.after = this.#stretch;
    this.#closed.set(this.#opened.length, piece);
  }

  read(isRightToLeft: boolean): void {
    this.isAtMark = false;
    this.#closed.clear();
    this.#touched = null;
    if (!isRightToLeft) return;
    this.#stretch.isRightToLeft = true;
    for (const { token } of this.#opened) token.isRightToLeft = true;
  }

  order(): ReadonlyMap<number, string> {
    const order = this.#ordered.map((piece): [number, string] => [piece.index, orderOf(piece)]);
    return new Map(order.filter(([, words]) => words !== ""));
  }
}

function orderOf(piece: Piece): string {
  const { isRightToLeft, before, after } = piece.token;
  // Beside a word without a token, the browser would turn the two around if they were apart.
  if (before.isRightToLeft || after.isRightToLeft) return endsOf(piece);
  return isRightToLeft ? apart(piece) : "";
}

function endsOf({ token, isStart, isEnd }: Piece): string {
  const { isRightToLeft, before, after } = token;
  const words: string[] = [];
  if (isStart && (isRightToLeft || before.isRightToLeft)) words.push("start");
  if (isEnd && (isRightToLeft || after.isRightToLeft)) words.push("end");
  return words.join(" ");
}

/** Two tokens that touch would be apart together. */
function apart({ token, isStart }: Piece): string {
  return isStart && token.touched?.isRightToLeft === true ? "apart start" : "apart";
}
