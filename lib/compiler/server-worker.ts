/// <reference lib="webworker" />

// The compiler's language server, `crates/driver/browser` in the compiler repo: a wasm library
// with one export, `receive`, that reads an LSP message from stdin and writes to stdout the
// `messages` to send and the `wait`, in milliseconds, before it is called again with nothing on
// stdin to check the files changed meanwhile. This worker keeps one instance and passes messages
// both ways: each LSP message the page posts goes in, and each one the server sends comes out.
// It also posts `{ idle: true }` once nothing is queued or waits to be checked, as a check that
// found nothing publishes nothing, and `{ crashed }` when the instance has died, after which it takes no more
// messages. Very deep code can overflow wasm's stack, a trap, or the browser's, a `RangeError`.

const server = WebAssembly.compileStreaming(fetch('/peeper.wasm'));

const SUCCESS = 0;
const NO_SUCH_FILE_DESCRIPTOR = 8;
const NOT_SUPPORTED = 52;
const STDIN = 0;
const STDOUT = 1;

type Said = { messages: object[]; wait: number | null };

/** A new instance of the server, as a call that gives it a message, or none, and what it said. */
async function started(): Promise<(message?: object) => Said> {
  // Read anew each time: when wasm's memory grows, an old view of it goes empty.
  let memory: () => DataView;
  let stdin = new Uint8Array();
  let stdout: Uint8Array[] = [];
  const bytes = (at: number, length: number) => new Uint8Array(memory().buffer, at, length);
  const imports = {
    fd_read(fd: number, buffers: number, count: number, read: number) {
      if (fd !== STDIN) return NO_SUCH_FILE_DESCRIPTOR;
      let total = 0;
      for (let index = 0; index < count; index++) {
        const at = memory().getUint32(buffers + index * 8, true);
        const room = memory().getUint32(buffers + index * 8 + 4, true);
        const piece = stdin.subarray(0, room);
        bytes(at, piece.length).set(piece);
        stdin = stdin.subarray(piece.length);
        total += piece.length;
      }
      memory().setUint32(read, total, true);
      return SUCCESS;
    },
    fd_write(fd: number, buffers: number, count: number, written: number) {
      let total = 0;
      for (let index = 0; index < count; index++) {
        const at = memory().getUint32(buffers + index * 8, true);
        const length = memory().getUint32(buffers + index * 8 + 4, true);
        if (fd === STDOUT) stdout.push(bytes(at, length).slice());
        total += length;
      }
      memory().setUint32(written, total, true);
      return SUCCESS;
    },
    random_get(at: number, length: number) {
      crypto.getRandomValues(bytes(at, length));
      return SUCCESS;
    },
    clock_time_get(_clock: number, _precision: bigint, time: number) {
      memory().setBigUint64(
        time,
        BigInt(Math.round(performance.timeOrigin + performance.now())) * 1_000_000n,
        true,
      );
      return SUCCESS;
    },
    environ_sizes_get(count: number, size: number) {
      memory().setUint32(count, 0, true);
      memory().setUint32(size, 0, true);
      return SUCCESS;
    },
    environ_get: () => SUCCESS,
    sched_yield: () => SUCCESS,
    fd_close: () => SUCCESS,
    fd_prestat_get: () => NO_SUCH_FILE_DESCRIPTOR,
    fd_prestat_dir_name: () => NO_SUCH_FILE_DESCRIPTOR,
    fd_fdstat_get: () => NO_SUCH_FILE_DESCRIPTOR,
    fd_filestat_get: () => NO_SUCH_FILE_DESCRIPTOR,
    fd_readdir: () => NO_SUCH_FILE_DESCRIPTOR,
    path_filestat_get: () => NOT_SUPPORTED,
    path_open: () => NOT_SUPPORTED,
    proc_exit(code: number): never {
      throw new Error(`the server exited with ${code}`);
    },
  };
  const instance = await WebAssembly.instantiate(await server, {
    wasi_snapshot_preview1: imports,
  });
  const exports = instance.exports as { memory: WebAssembly.Memory; receive: () => void };
  memory = () => new DataView(exports.memory.buffer);
  return (message) => {
    stdin = new TextEncoder().encode(message === undefined ? '' : JSON.stringify(message));
    stdout = [];
    exports.receive();
    return JSON.parse(new TextDecoder().decode(concatenated(stdout)));
  };
}

function concatenated(pieces: Uint8Array[]) {
  const whole = new Uint8Array(pieces.reduce((length, piece) => length + piece.length, 0));
  let at = 0;
  for (const piece of pieces) {
    whole.set(piece, at);
    at += piece.length;
  }
  return whole;
}

let receive: Promise<(message?: object) => Said> | undefined;
let waiting: ReturnType<typeof setTimeout> | undefined;
let crashed = false;
let queued = 0; // messages not yet given to the server

/** Gives the server `message`, or tells it its wait has passed, and posts what it says. */
async function pass(message?: object) {
  queued -= 1;
  if (crashed) return;
  receive ??= started();
  try {
    const { messages, wait } = (await receive)(message);
    for (const each of messages) postMessage(each);
    clearTimeout(waiting);
    if (wait !== null) waiting = setTimeout(() => queue(), wait);
    else if (queued === 0) postMessage({ idle: true });
  } catch (stopped) {
    crashed = true;
    clearTimeout(waiting);
    const crash =
      stopped instanceof WebAssembly.RuntimeError || stopped instanceof RangeError
        ? 'this code is too deeply nested to check here'
        : 'the compiler could not start';
    postMessage({ crashed: crash });
  }
}

// One after another, in the order they came: each waits for the one before it.
let last = Promise.resolve();
function queue(message?: object) {
  queued += 1;
  last = last.then(() => pass(message));
}
addEventListener('message', ({ data }: MessageEvent<object>) => queue(data));
