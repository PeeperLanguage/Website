/** Why there is no reply when the checker never got going. */
export const CHECKER_FAILED = 'the checker could not start';

/** A line and a UTF-16 column in a file, both from 1. */
export interface Position {
  line: number;
  column: number;
}

/** A place in a file the checker points at, and what it says there. */
export interface Place {
  file: string;
  start: Position;
  end: Position;
  message: string;
}

/** One diagnostic, as `crates/driver/browser` in the compiler repo gives it. */
export interface Entry {
  severity: 'error' | 'warning' | 'info' | 'hint';
  code: string; // empty for a problem with peeper.toml
  message: string;
  place: Place | null;
  related: Place[];
}

/** What a program did when it ran. */
export interface Ran {
  output: { stream: 'stdout' | 'stderr'; text: string }[]; // as written, a panic's text last
  exit_code: number;
}

export interface CheckRequest {
  id: number;
  files: Record<string, string>;
  run?: boolean; // run the program too, if the check lets it start
  // Hover and definition there, unless it asks for something else; a rename has the new name.
  place?: Position & {
    file: string;
    ask?: 'completion' | 'references' | 'rename';
    new_name?: string;
  };
  tokens?: string; // a file to color each name of
}

export type CheckReply =
  | { id: number; entries: Entry[]; failure?: undefined }
  | { id: number; failure: string; entries?: undefined };

interface CompletionList {
  start: Position;
  end: Position;
  items: {
    name: string;
    kind:
      | 'Function'
      | 'Method'
      | 'Field'
      | 'Variable'
      | 'Constant'
      | 'Struct'
      | 'Interface'
      | 'Enum'
      | 'Module'
      | 'TypeParameter';
    detail: string | null;
    snippet: string | null;
    startColumn?: number;
    filterText?: string;
  }[];
}

/**
 * At a place: completion, Markdown hover and a definition in a page file, every place in the
 * page's files the name there is written, or the places a rename edits, or why it is refused.
 */
export type PlaceReply = { id: number } & (
  | { hover: string | null; definition: Omit<Place, 'message'> | null }
  | { completion: CompletionList | null }
  | { references: Omit<Place, 'message'>[] }
  | { rename: Omit<Place, 'message'>[] }
  | { refused: string }
  | { failure: string }
);

/** Each name written in a file, by what it stands for: a token type of the protocol Monaco speaks. */
export type TokensReply = { id: number } & (
  | { tokens: { start: Position; end: Position; type: string; readonly: boolean }[] }
  | { failure: string }
);

/** What pressing Run gave: `diagnostics` as a terminal shows them, and `run` if it started. */
export type RunReply =
  | { id: number; diagnostics: string; run: Ran | null; failure?: undefined }
  | { id: number; failure: string; diagnostics?: undefined };
