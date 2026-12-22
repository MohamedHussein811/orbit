// Reader view: how articles look in it, and whether they open in it by themselves.

import { normalizeHosts } from "./shields.ts";

export const READER_THEMES = ["auto", "light", "sepia", "dark"] as const;
export type ReaderTheme = (typeof READER_THEMES)[number];
export const READER_FONTS = ["sans", "serif"] as const;
export type ReaderFont = (typeof READER_FONTS)[number];

export const MIN_SIZE = 14;
export const MAX_SIZE = 32;

export interface ReaderSettings {
  /** Opens every article in reader view. */
  auto: boolean;
  /** Sites where |auto| does nothing. */
  except: string[];
  theme: ReaderTheme;
  font: ReaderFont;
  /** Text size in pixels. */
  size: number;
}

export function sanitizeReader(raw: unknown): ReaderSettings {
  const source = (raw ?? {}) as Partial<ReaderSettings>;
  const size = Math.round(Number(source.size));
  return {
    auto: source.auto === true,
    except: normalizeHosts(source.except),
    theme: READER_THEMES.includes(source.theme as ReaderTheme) ? (source.theme as ReaderTheme) : "auto",
    font: READER_FONTS.includes(source.font as ReaderFont) ? (source.font as ReaderFont) : "sans",
    size: size >= MIN_SIZE && size <= MAX_SIZE ? size : 19,
  };
}
