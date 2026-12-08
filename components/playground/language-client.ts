import type * as Monaco from 'monaco-editor';
import { connectServer } from '@/lib/compiler/language-server';

export const LANGUAGE = 'peeper';

interface Position {
  line: number;
  character: number;
}

interface Range {
  start: Position;
  end: Position;
}

interface Location {
  uri: string;
  range: Range;
}

/** A diagnostic as the server publishes it. */
export interface Diagnostic {
  range: Range;
  severity: 1 | 2 | 3 | 4; // error, warning, information, hint
  code: string;
  message: string;
  relatedInformation?: { location: Location; message: string }[];
}

/** Each severity's name in Monaco, by its LSP number from 1. */
export const SEVERITIES = ['Error', 'Warning', 'Info', 'Hint'] as const;

interface TextEdit {
  range: Range;
  newText: string;
}

/** An edit as the page asks for them (`documentChanges`): each file's with the version it was made for. */
interface WorkspaceEdit {
  documentChanges: { textDocument: { uri: string; version: number | null }; edits: TextEdit[] }[];
}

interface CompletionItem {
  label: string;
  kind?: number;
  detail?: string;
  sortText?: string;
  filterText?: string;
  insertText?: string;
  insertTextFormat?: 1 | 2; // plain text, snippet
  textEdit?: TextEdit;
}

interface CodeAction {
  title: string;
  kind?: string;
  isPreferred?: boolean;
  edit?: WorkspaceEdit;
}

/** Monaco's name of each LSP completion kind, by its number from 1. */
const COMPLETION_KINDS = [
  'Text',
  'Method',
  'Function',
  'Constructor',
  'Field',
  'Variable',
  'Class',
  'Interface',
  'Module',
  'Property',
  'Unit',
  'Value',
  'Enum',
  'Keyword',
  'Snippet',
  'Color',
  'File',
  'Reference',
  'Folder',
  'EnumMember',
  'Constant',
  'Struct',
  'Event',
  'Operator',
  'TypeParameter',
] as const;

/** What the latest check found, by each file's URI, or why there is no check. */
export type Checked = { published: Map<string, Diagnostic[]> } | { failure: string };

/** Monaco's range of an LSP one: lines and UTF-16 columns from 1, not from 0. */
function range({ start, end }: Range): Monaco.IRange {
  return {
    startLineNumber: start.line + 1,
    startColumn: start.character + 1,
    endLineNumber: end.line + 1,
    endColumn: end.character + 1,
  };
}

function at(model: Monaco.editor.ITextModel, position: Monaco.IPosition) {
  return {
    textDocument: { uri: model.uri.toString() },
    position: { line: position.lineNumber - 1, character: position.column - 1 },
  };
}

/**
 * What Monaco shows for `diagnostic` in `model`: a wavy line, and all it said on hover. An empty
 * range at a line's end, as a missing `;`, is drawn under the last character: Monaco would draw it
 * under the next one, the inline diagnostic there.
 */
export function marker(
  api: typeof Monaco,
  model: Monaco.editor.ITextModel,
  { severity, code, message, range: place, relatedInformation }: Diagnostic,
): Monaco.editor.IMarkerData {
  const { start, end } = place;
  const atLineEnd =
    start.line === end.line &&
    start.character === end.character &&
    start.line < model.getLineCount() &&
    start.character > 0 &&
    start.character + 1 >= model.getLineMaxColumn(start.line + 1);
  return {
    severity: api.MarkerSeverity[SEVERITIES[severity - 1]],
    code,
    message,
    ...range(place),
    ...(atLineEnd && { startColumn: start.character }),
    relatedInformation: (relatedInformation ?? []).map(({ location, message }) => ({
      resource: api.Uri.parse(location.uri),
      message,
      ...range(location.range),
    })),
  };
}

/**
 * The compiler's language server for the Peeper files of `models`, as Monaco's hover, definition,
 * completion, references, highlight, rename, quick fixes and each name's color. Each model is
 * given to the server with `opened`. What a check found goes to `checked` once nothing waits to
 * be checked, and a definition in another file is opened with `open`. Disposing ends the
 * providers and the server.
 */
export function connectEditor(
  api: typeof Monaco,
  models: Map<string, Monaco.editor.ITextModel>,
  open: (file: string, at: Monaco.IRange | Monaco.IPosition | undefined) => void,
  checked: (result: Checked) => void,
) {
  const documentOf = (model: Monaco.editor.ITextModel) => ({
    uri: model.uri.toString(),
    languageId: model.getLanguageId(),
    version: model.getVersionId(),
    text: model.getValue(),
  });
  // By URI as Monaco spells it, which may escape a character the server's spelling does not.
  const keyOf = (uri: string) => api.Uri.parse(uri).toString();
  const fileOf = (key: string) =>
    [...models].find(([, model]) => model.uri.toString() === key)?.[0];
  const modelOf = (uri: string) => {
    const file = fileOf(keyOf(uri));
    return file === undefined ? undefined : models.get(file);
  };
  let published = new Map<string, Diagnostic[]>();
  let unreported = true; // a check came, or the server started, since `checked` last heard
  const tokensChanged = new api.Emitter<void>();
  const server = connectServer({
    documents: () => [...models.values()].map(documentOf),
    received(method, params) {
      if (method === 'workspace/semanticTokens/refresh') return tokensChanged.fire();
      if (method !== 'textDocument/publishDiagnostics') return;
      const { uri, diagnostics } = params as { uri: string; diagnostics: Diagnostic[] };
      // A hint repeats a label of another diagnostic, whose hover Monaco shows it in.
      published.set(
        keyOf(uri),
        diagnostics.filter(({ severity }) => severity !== 4),
      );
      unreported = true;
    },
    idle() {
      if (!unreported) return;
      unreported = false;
      checked({ published: new Map(published) });
    },
    crashed(why) {
      published = new Map();
      unreported = true;
      checked({ failure: why });
    },
  });
  /** The answer to `method`, or null when the server failed to give one. */
  const ask = (method: string, params: object) => server.request(method, params).catch(() => null);
  /** Monaco's edits of the page's files that `edit` makes; one in a file the page lacks is left out. */
  const textEdits = ({ documentChanges }: WorkspaceEdit) =>
    documentChanges.flatMap(({ textDocument, edits }) => {
      const written = modelOf(textDocument.uri);
      if (!written) return [];
      return edits.map(({ range: place, newText }) => ({
        resource: written.uri,
        textEdit: { range: range(place), text: newText },
        versionId: textDocument.version ?? undefined, // Monaco refuses it once the file changed
      }));
    });
  const providers = [
    api.languages.registerHoverProvider(LANGUAGE, {
      async provideHover(model, position) {
        const hover = (await ask('textDocument/hover', at(model, position))) as {
          contents: { value: string };
        } | null;
        return hover && { contents: [{ value: hover.contents.value }] };
      },
    }),
    api.languages.registerDefinitionProvider(LANGUAGE, {
      async provideDefinition(model, position) {
        const found = (await ask(
          'textDocument/definition',
          at(model, position),
        )) as Location | null;
        const declared = found && modelOf(found.uri);
        return declared ? { uri: declared.uri, range: range(found.range) } : null;
      },
    }),
    api.languages.registerCompletionItemProvider(LANGUAGE, {
      triggerCharacters: ['.', ':'],
      async provideCompletionItems(model, position, _context, token) {
        const items = (await ask('textDocument/completion', at(model, position))) as
          | CompletionItem[]
          | null;
        // Monaco adjusts the replacement when more of the same word has been typed.
        if (token.isCancellationRequested || model.isDisposed() || !items) return null;
        const word = model.getWordUntilPosition(position);
        const typed = {
          startLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endLineNumber: position.lineNumber,
          endColumn: position.column,
        };
        return {
          suggestions: items.map((item) => ({
            label: item.label,
            kind: api.languages.CompletionItemKind[COMPLETION_KINDS[(item.kind ?? 1) - 1]],
            detail: item.detail,
            sortText: item.sortText,
            filterText: item.filterText,
            insertText: item.textEdit?.newText ?? item.insertText ?? item.label,
            insertTextRules:
              item.insertTextFormat === 2
                ? api.languages.CompletionItemInsertTextRule.InsertAsSnippet
                : undefined,
            range: item.textEdit ? range(item.textEdit.range) : typed,
          })),
        };
      },
    }),
    api.languages.registerReferenceProvider(LANGUAGE, {
      async provideReferences(model, position) {
        const found = (await ask('textDocument/references', {
          ...at(model, position),
          context: { includeDeclaration: true },
        })) as Location[] | null;
        return (found ?? []).flatMap((place) => {
          const written = modelOf(place.uri);
          return written ? [{ uri: written.uri, range: range(place.range) }] : [];
        });
      },
    }),
    api.languages.registerDocumentHighlightProvider(LANGUAGE, {
      async provideDocumentHighlights(model, position) {
        const found = (await ask('textDocument/documentHighlight', at(model, position))) as
          | { range: Range }[]
          | null;
        return (found ?? []).map((place) => ({ range: range(place.range) }));
      },
    }),
    api.languages.registerRenameProvider(LANGUAGE, {
      async provideRenameEdits(model, position, newName) {
        try {
          const edit = (await server.request('textDocument/rename', {
            ...at(model, position),
            newName,
          })) as WorkspaceEdit | null;
          return { edits: edit ? textEdits(edit) : [] };
        } catch (refused) {
          return { edits: [], rejectReason: (refused as Error).message };
        }
      },
    }),
    api.languages.registerCodeActionProvider(LANGUAGE, {
      async provideCodeActions(model, asked, context) {
        // The server finds a diagnostic's fixes in what it published, which Monaco's markers lack.
        const here = (published.get(model.uri.toString()) ?? []).filter((diagnostic) =>
          api.Range.areIntersectingOrTouching(range(diagnostic.range), asked),
        );
        const actions = (await ask('textDocument/codeAction', {
          textDocument: { uri: model.uri.toString() },
          range: {
            start: { line: asked.startLineNumber - 1, character: asked.startColumn - 1 },
            end: { line: asked.endLineNumber - 1, character: asked.endColumn - 1 },
          },
          context: { diagnostics: here, only: context.only ? [context.only] : undefined },
        })) as CodeAction[] | null;
        return {
          actions: (actions ?? []).map(({ title, kind, isPreferred, edit }) => ({
            title,
            kind,
            isPreferred,
            edit: edit && { edits: textEdits(edit) },
          })),
          dispose() {},
        };
      },
    }),
    api.languages.registerDocumentSemanticTokensProvider(LANGUAGE, {
      onDidChange: tokensChanged.event,
      // Asked for once tokens came, and the answer to `initialize` came before them.
      getLegend: () =>
        (
          server.capabilities() as {
            semanticTokensProvider: { legend: Monaco.languages.SemanticTokensLegend };
          }
        ).semanticTokensProvider.legend,
      async provideDocumentSemanticTokens(model) {
        const tokens = (await ask('textDocument/semanticTokens/full', {
          textDocument: { uri: model.uri.toString() },
        })) as { data: number[] } | null;
        return tokens && { data: new Uint32Array(tokens.data) };
      },
      releaseDocumentSemanticTokens() {},
    }),
    api.editor.registerEditorOpener({
      openCodeEditor(source, resource, at) {
        // The file shown moves its own cursor.
        if (source.getModel()?.uri.toString() === resource.toString()) return false;
        const file = fileOf(resource.toString());
        if (file !== undefined) open(file, at);
        return file !== undefined;
      },
    }),
  ];
  return {
    /** Gives `model` to the server, and each change to it, until it is disposed. */
    opened(model: Monaco.editor.ITextModel) {
      server.notify('textDocument/didOpen', { textDocument: documentOf(model) });
      model.onDidChangeContent(() =>
        server.notify('textDocument/didChange', {
          textDocument: { uri: model.uri.toString(), version: model.getVersionId() },
          contentChanges: [{ text: model.getValue() }],
        }),
      );
      model.onWillDispose(() =>
        server.notify('textDocument/didClose', { textDocument: { uri: model.uri.toString() } }),
      );
    },
    dispose() {
      for (const provider of providers) provider.dispose();
      tokensChanged.dispose();
      server.dispose();
    },
  };
}
