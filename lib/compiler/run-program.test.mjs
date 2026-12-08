import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runProgram } from './run-program.ts';

class FakeWorker extends EventTarget {
  static all = [];
  sent = [];
  terminated = false;
  constructor() {
    super();
    FakeWorker.all.push(this);
  }
  postMessage(message) {
    this.sent.push(message);
  }
  terminate() {
    this.terminated = true;
  }
  /** The `peeper/run` requests it was sent. */
  runs() {
    return this.sent.filter(({ method }) => method === 'peeper/run');
  }
  reply(data) {
    this.dispatchEvent(Object.assign(new Event('message'), { data }));
  }
}

test('programs share one server, each answer finds its asker, and a failure is not kept', async () => {
  globalThis.Worker = FakeWorker;
  const one = { 'src/main.peep': 'one' };
  const two = { 'src/main.peep': 'two' };
  const firstOne = runProgram(one);
  const firstTwo = runProgram(two);
  assert.equal(FakeWorker.all.length, 1, 'one server for both');
  const [worker] = FakeWorker.all;
  assert.equal(worker.sent[0].method, 'initialize', 'started first');
  const [askedOne, askedTwo] = worker.runs();
  assert.deepEqual(askedOne.params.files, one);

  worker.reply({ id: askedTwo.id, result: { diagnostics: 'second', run: null } });
  worker.reply({ id: askedOne.id, result: { diagnostics: 'first', run: null } });
  assert.equal((await firstOne).diagnostics, 'first');
  assert.equal((await firstTwo).diagnostics, 'second');

  assert.equal(runProgram(one), firstOne, 'the same program is not run again');
  assert.equal(worker.runs().length, 2);

  const refused = { 'src/main.peep': 'refused' };
  const firstRefused = runProgram(refused);
  worker.reply({ id: worker.runs().at(-1).id, error: { code: -32602, message: 'no' } });
  assert.equal((await firstRefused).failure, 'no');
  await new Promise((done) => setImmediate(done));
  const again = runProgram(refused);
  assert.notEqual(again, firstRefused, 'a failure is tried again');

  // The server dies with a question open: it is answered, and the next asks a new server.
  worker.dispatchEvent(new Event('error'));
  assert.ok(worker.terminated);
  assert.match((await again).failure, /could not start/);
  const afterCrash = runProgram({ 'src/main.peep': 'after' });
  assert.equal(FakeWorker.all.length, 2, 'a new server');
  const next = FakeWorker.all[1];
  next.reply({ id: next.runs()[0].id, result: { diagnostics: 'fine', run: null } });
  assert.equal((await afterCrash).diagnostics, 'fine');
  delete globalThis.Worker;
});
