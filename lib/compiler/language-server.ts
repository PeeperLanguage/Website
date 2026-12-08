/** A document the editor has open, as the server is told of it. */
export interface Document {
  uri: string;
  languageId: string;
  version: number;
  text: string;
}

/** What the page hears from the server besides answers. */
export interface ServerEvents {
  /** The documents the editor has open, to open again in a new server after a crash. */
  documents(): Document[];
  /** A notification or a request, such as `textDocument/publishDiagnostics`; a request is answered with null. */
  received(method: string, params: unknown): void;
  /** Nothing is queued or waits to be checked, so what was published is all the server found. */
  idle(): void;
  /** The server died, saying why; the next message starts another. */
  crashed(why: string): void;
}

/** What the page tells the server it can do (`initialize`). */
const CAPABILITIES = {
  textDocument: { completion: { completionItem: { snippetSupport: true } } },
  workspace: { workspaceEdit: { documentChanges: true }, semanticTokens: { refreshSupport: true } },
};

type Answer = { resolve(result: unknown): void; reject(error: Error): void };

/**
 * The compiler's language server in a worker (`server-worker.ts`), spoken to in LSP. A request's
 * promise is its result, or fails with the server's error, or with why the server died. A server
 * that died is started again by the next message, with each open document, so code that crashes
 * it crashes it once per edit, not over and over. Disposing ends it for good.
 */
export function connectServer(events: Partial<ServerEvents> = {}) {
  let worker: Worker | undefined;
  let ended = false;
  let lastId = 0;
  const waiting = new Map<number, Answer>();
  // What the server said it can do, once the first server answers `initialize`.
  let capabilities: Record<string, unknown> | undefined;

  function post(message: object) {
    worker?.postMessage({ jsonrpc: '2.0', ...message });
  }

  function died(why: string) {
    worker?.terminate();
    worker = undefined;
    for (const answer of waiting.values()) answer.reject(new Error(why));
    waiting.clear();
    events.crashed?.(why);
  }

  function running() {
    if (worker || ended) return;
    worker = new Worker(new URL('./server-worker.ts', import.meta.url));
    worker.addEventListener('error', () => died('the compiler could not start'));
    worker.addEventListener('message', ({ data }: MessageEvent) => {
      if ('crashed' in data) return died(data.crashed);
      if ('idle' in data) return events.idle?.();
      if ('method' in data) {
        if ('id' in data) post({ id: data.id, result: null });
        return events.received?.(data.method, data.params);
      }
      const answer = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) answer?.reject(new Error(data.error.message));
      else answer?.resolve(data.result);
    });
    // Answered before anything after it, as the worker takes messages in order.
    const id = ++lastId;
    waiting.set(id, {
      resolve: (result) => {
        capabilities = (result as { capabilities: Record<string, unknown> }).capabilities;
      },
      reject() {},
    });
    post({ id, method: 'initialize', params: { capabilities: CAPABILITIES } });
    post({ method: 'initialized', params: {} });
    for (const document of events.documents?.() ?? []) {
      post({ method: 'textDocument/didOpen', params: { textDocument: document } });
    }
  }

  running();
  return {
    request(method: string, params: object) {
      running();
      const id = ++lastId;
      return new Promise<unknown>((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        post({ id, method, params });
      });
    },
    notify(method: string, params: object) {
      running();
      post({ method, params });
    },
    capabilities: () => capabilities,
    dispose() {
      ended = true;
      worker?.terminate();
      worker = undefined;
      waiting.clear();
    },
  };
}

export type Server = ReturnType<typeof connectServer>;
