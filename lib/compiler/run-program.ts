import { connectServer, type Server } from './language-server.ts';

/** What a program did when it ran. */
export interface Ran {
  output: { stream: 'stdout' | 'stderr'; text: string }[]; // as written, a panic's text last
  exit_code: number;
}

/** What pressing Run gave: `diagnostics` as a terminal shows them, and `run` if it started. */
export type RunReply =
  | { diagnostics: string; run: Ran | null; failure?: undefined }
  | { failure: string; diagnostics?: undefined };

/** What `server` says for the project `files`, and what the program printed (`peeper/run`). */
export function runOn(server: Server, files: Record<string, string>): Promise<RunReply> {
  return server.request('peeper/run', { files }).then(
    (reply) => reply as RunReply,
    (error: Error) => ({ failure: error.message }),
  );
}

let server: Server | undefined;
// A program gives the same answer each time, so a page showing it twice runs it once.
const runs = new Map<string, Promise<RunReply>>();

/** What the compiler in this page says for the project `files`, and what the program printed. */
export function runProgram(files: Record<string, string>): Promise<RunReply> {
  const key = JSON.stringify(files);
  const known = runs.get(key);
  if (known) return known;
  server ??= connectServer();
  const reply = runOn(server, files);
  runs.set(key, reply);
  // A failure says nothing about the program, so the next page to ask tries again.
  reply.then(({ failure }) => {
    if (failure !== undefined) runs.delete(key);
  });
  return reply;
}
