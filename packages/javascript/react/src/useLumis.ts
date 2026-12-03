import type { EffectCallback, ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import type { LumisOptions } from "./clientShared.js";
import type { LumisRenderOptions } from "./common.js";
import {
  getHighlighter,
  getLanguageId,
  highlightHtml,
  highlightToReactNode,
  isHighlighterPromise,
  isLoadedLanguage,
  isUnknownLanguage,
  toReactNode,
} from "./clientShared.js";

export interface UseLumisOptions
  extends LumisOptions, Pick<LumisRenderOptions, "inline" | "attrs"> {}

export interface UseLumisResult {
  content: ReactNode | null;
  error: Error | undefined;
  isLoading: boolean;
}

function normalizeError(error: unknown): Error {
  return error instanceof Error
    ? error
    : new Error("Failed to render code block", { cause: error });
}

interface AsyncState {
  request: LumisRequest;
  content?: ReactNode;
  error?: Error;
}

interface LumisRequest {
  highlighter: ReturnType<typeof getHighlighter>;
  renderOptions: LumisRenderOptions;
}

interface SyncState {
  content: ReactNode | null;
  error: Error | undefined;
  needsLoad: boolean;
}

// Async results apply only to the request that produced them and only while a load is needed.
function toResult(syncState: SyncState, asyncState: AsyncState | undefined): UseLumisResult {
  if (!syncState.needsLoad) {
    return { content: syncState.content, error: syncState.error, isLoading: false };
  }

  const content = asyncState?.content ?? null;
  const error = asyncState?.error ?? syncState.error;
  return { content, error, isLoading: content == null && error == null };
}

export function useLumis(options: UseLumisOptions): UseLumisResult {
  const [asyncState, setAsyncState] = useState<AsyncState>();
  const highlighter = getHighlighter(options.highlighter);
  const { children, formatter, inline, attrs } = options;
  // A new request identity whenever an input changes keys the async state to its inputs.
  const request = useMemo<LumisRequest>(
    () => ({ highlighter, renderOptions: { children, formatter, inline, attrs } }),
    [highlighter, children, formatter, inline, attrs],
  );

  const syncState = useMemo((): SyncState => {
    if (isHighlighterPromise(highlighter)) {
      return {
        content: null,
        error: undefined,
        needsLoad: true,
      };
    }

    if (isUnknownLanguage(highlighter, options.formatter.language)) {
      return {
        content: null,
        error: new Error(
          `Language "${getLanguageId(options.formatter.language)}" is not loaded. Pass it to createHighlighter({ languages: [...] }) or call hl.loadLanguage(bundle).`,
        ),
        needsLoad: false,
      };
    }

    if (
      options.formatter.language != null &&
      !isLoadedLanguage(highlighter, options.formatter.language) &&
      getLanguageId(options.formatter.language) != null
    ) {
      return {
        content: null,
        error: undefined,
        needsLoad: true,
      };
    }

    try {
      const html = highlightHtml(highlighter, {
        children: options.children,
        formatter: options.formatter,
        inline: options.inline,
        attrs: options.attrs,
      });
      return {
        content: toReactNode(html),
        error: undefined,
        needsLoad: false,
      };
    } catch (error) {
      if (
        options.formatter.language != null &&
        !isLoadedLanguage(highlighter, options.formatter.language)
      ) {
        return {
          content: null,
          error: undefined,
          needsLoad: true,
        };
      }

      return {
        content: null,
        error: normalizeError(error),
        needsLoad: false,
      };
    }
  }, [highlighter, options.children, options.formatter, options.inline, options.attrs]);

  const { needsLoad } = syncState;

  useEffect((): ReturnType<EffectCallback> => {
    if (!needsLoad) {
      return undefined;
    }

    let active = true;

    void highlightToReactNode(request.highlighter, request.renderOptions)
      .then((content) => {
        if (active) {
          setAsyncState({ request, content });
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setAsyncState({ request, error: normalizeError(error) });
        }
      });

    return () => {
      active = false;
    };
  }, [needsLoad, request]);

  return toResult(syncState, asyncState?.request === request ? asyncState : undefined);
}
