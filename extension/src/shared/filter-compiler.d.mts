import type { HidingExceptions, SiteCosmetic } from "./shields.ts";

export interface CompileStats {
  lines: number;
  compiled: number;
  skipped: Record<string, number>;
}

type Rule = chrome.declarativeNetRequest.Rule;

export interface PopupRules {
  hosts: string[];
  scoped: Record<string, string[]>;
  patterns: Array<{ regex: string; flags: string }>;
}

export function preprocess(text: string): string;
export function hostToAscii(name: string): string;
export function cosmeticShard(host: string): number;
export function compileFilters(texts: readonly string[]): { rules: Rule[]; stats: CompileStats };
export function compilePages(texts: readonly string[]): { rules: Rule[] };
export function compileParams(texts: readonly string[]): { rules: Rule[]; stats: CompileStats };
export function compilePopups(texts: readonly string[]): PopupRules;
export function compileHidingExceptions(texts: readonly string[]): HidingExceptions;
export function compileCosmetic(texts: readonly string[], options?: { anySelector?: boolean }): {
  generic: string[];
  shards: Array<Record<string, SiteCosmetic>>;
  stats: { hide: number; unhide: number; style: number; genericSkipped: number; skipped: number };
};
