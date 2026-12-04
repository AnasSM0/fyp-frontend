// HirdUp JavaScript/TypeScript harness: node js_harness.mjs /src/solution.mjs
// (TypeScript: node --experimental-transform-types js_harness.mjs /src/solution.mts)
//
// Reads {"kind": "function", "function", "signature", "tests": [{"index", "name",
// "args": [...]}]} or {"kind": "class", "class_name", "tests": [{"index", "name",
// "steps": [{"call", "args"} | {"advance": seconds}]}]} from /src/tests.json and
// prints one line per test on the real stdout:
//   @@RESULT@@ {"index": ..., "name": ..., "ok": true, "value": ..., "stdout": ...}
//   @@RESULT@@ {"index": ..., "name": ..., "ok": false, "error": ..., "stdout": ...}
// or, when the solution does not load (syntax error, error at import, function
// or class missing), one line @@COMPILE_ERROR@@ {"error": ...}.
// "ok" means the call returned; pass or fail is decided on the server. The
// server appends `globalThis.__hirdupEntry = <function or class>` to the
// solution, so it loads whether or not the candidate wrote `export`.
// A class test's value is an array with one entry per step (null for the
// constructor and advance steps); when step k throws, the line has "ok": false,
// "step": k and the k values before it.
//
// A void method's return value is never encoded (job.void_methods): null, as in
// Java and C++.
//
// Globals for the solution: `clock`, a fake clock that restarts at 0 for each test
// (now() in seconds, sleep(seconds), setTimeout(fn, ms) returning an id,
// clearTimeout(id); set_timeout / clear_timeout are aliases; time only moves
// through sleep and advance steps, which run due timers in order), and
// `CallbackFailure`, the error a scripted {"$callback": "fails_then"} argument
// throws while it is failing.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const RESULT = "@@RESULT@@ ";
const COMPILE_ERROR = "@@COMPILE_ERROR@@ ";
const VALUE_LIMIT = 16 * 1024;
const TRUNCATED = "\n... [output truncated]\n";
let budget = 16 * 1024; // candidate output kept across the whole run

const realStdoutWrite = process.stdout.write.bind(process.stdout);
const realStderrWrite = process.stderr.write.bind(process.stderr);

// encodedValue is spliced in as "value" without re-parsing it, so a deep but
// serialisable return value cannot crash the harness.
function emit(prefix, payload, encodedValue) {
  let line = JSON.stringify(payload);
  if (encodedValue !== undefined) line = line.slice(0, -1) + ',"value":' + encodedValue + "}";
  realStdoutWrite(prefix + line + "\n");
}

function replacer(_key, value) {
  if (value instanceof Map) return Object.fromEntries(value);
  if (value instanceof Set) return [...value];
  if (typeof value === "bigint") throw new TypeError("return value contains a BigInt");
  return value;
}

function describe(error) {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return `thrown value: ${String(error)}`;
}

// Candidate calls run with `virtual`: a returned promise is awaited, and while it is
// pending with fake timers due, virtual time jumps to the next timer (async code
// that awaits clock.setTimeout settles instantly). With no fake timers left it is
// awaited for real, under the run's wall clock.
async function captured(fn, virtual = false) {
  const parts = [];
  let truncated = false;
  const sink = (chunk, encoding, callback) => {
    const text = typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    if (text.length > budget) {
      if (budget) parts.push(text.slice(0, budget));
      budget = 0;
      truncated = true;
    } else {
      parts.push(text);
      budget -= text.length;
    }
    const done = typeof encoding === "function" ? encoding : callback;
    if (typeof done === "function") done();
    return true;
  };
  process.stdout.write = sink;
  process.stderr.write = sink;
  let value;
  let error = null;
  try {
    value = virtual ? await settleVirtually(fn()) : await fn();
  } catch (caught) {
    error = caught ?? new Error("undefined was thrown");
  } finally {
    process.stdout.write = realStdoutWrite;
    process.stderr.write = realStderrWrite;
  }
  return { value, error, stdout: parts.join("") + (truncated ? TRUNCATED : "") };
}

const MAX_DELAY_US = 1e15; // about 31 years of virtual time

// A delay in whole microseconds, clamped to [0, MAX_DELAY_US]: virtual time is an
// integer, so sums of delays never drift.
function micros(amount, perUnit) {
  if (typeof amount !== "number") throw new TypeError(`expected a number, got ${typeof amount}`);
  const us = amount * perUnit;
  if (!(us > 0)) return 0; // also NaN
  return us >= MAX_DELAY_US ? MAX_DELAY_US : Math.floor(us + 0.5);
}

const realSetImmediate = setImmediate;
const drainMicrotasks = () => new Promise((resolve) => realSetImmediate(resolve));

async function settleVirtually(value) {
  if (value === null || (typeof value !== "object" && typeof value !== "function") || typeof value.then !== "function") {
    return value;
  }
  const promise = Promise.resolve(value);
  let settled = false;
  promise.then(() => (settled = true), () => (settled = true));
  for (;;) {
    await drainMicrotasks();
    if (settled || !clock.runNext()) return await promise;
  }
}

class FakeClock {
  #now = 0;
  #timers = []; // {due, id, fn}, kept sorted by (due, id)
  #nextId = 1;

  reset() {
    this.#now = 0;
    this.#timers = [];
    this.#nextId = 1;
  }
  now() {
    return this.#now / 1e6;
  }
  setTimeout(fn, ms = 0) {
    if (typeof fn !== "function") throw new TypeError("setTimeout needs a function");
    const timer = { due: this.#now + micros(ms, 1e3), id: this.#nextId++, fn };
    let at = this.#timers.length;
    while (at > 0 && this.#timers[at - 1].due > timer.due) at--;
    this.#timers.splice(at, 0, timer);
    return timer.id;
  }
  clearTimeout(id) {
    this.#timers = this.#timers.filter((timer) => timer.id !== id);
  }
  set_timeout(fn, ms) {
    return this.setTimeout(fn, ms);
  }
  clear_timeout(id) {
    this.clearTimeout(id);
  }
  sleep(seconds) {
    this.advance(seconds);
  }
  // Harness only: run the next timer, moving time to it; false when none is left.
  runNext() {
    const timer = this.#timers.shift();
    if (!timer) return false;
    this.#now = Math.max(this.#now, timer.due);
    timer.fn();
    return true;
  }
  // Harness only (advance steps): like advance, letting promise callbacks run
  // between timers so async code sees each timer's time.
  async advanceSettling(seconds) {
    const target = this.#now + micros(seconds, 1e6);
    for (;;) {
      await drainMicrotasks();
      if (!this.#timers.length || this.#timers[0].due > target) break;
      this.runNext();
    }
    this.#now = Math.max(this.#now, target);
    await drainMicrotasks();
  }
  // Move time forward, running each due timer at its own time (ties: first set, first run).
  advance(seconds) {
    const target = this.#now + micros(seconds, 1e6);
    while (this.#timers.length && this.#timers[0].due <= target) {
      const timer = this.#timers.shift();
      this.#now = Math.max(this.#now, timer.due);
      timer.fn();
    }
    this.#now = Math.max(this.#now, target);
  }
}

class CallbackFailure extends Error {
  constructor(message) {
    super(message);
    this.name = "CallbackFailure";
  }
}

function failsThen(spec) {
  const { fail_times: failTimes, returns } = spec;
  let calls = 0;
  return () => {
    calls += 1;
    if (calls <= failTimes) throw new CallbackFailure(`callback failed on call ${calls} (it fails its first ${failTimes} calls)`);
    return structuredClone(returns);
  };
}

// Scripted callbacks in the arguments become functions.
function buildArgs(args) {
  return args.map((a) => (a !== null && typeof a === "object" && a.$callback === "fails_then" ? failsThen(a) : a));
}

const clock = new FakeClock();
for (const name of ["setTimeout", "clearTimeout", "set_timeout", "clear_timeout", "sleep", "now"]) {
  clock[name] = clock[name].bind(clock); // so `const { now } = clock` works too
}
Object.defineProperty(globalThis, "clock", { value: clock, writable: false });
Object.defineProperty(globalThis, "CallbackFailure", { value: CallbackFailure, writable: false });

// {encoded} or {problem}: JSON for a returned value, within the size limit.
function encode(value) {
  let encoded;
  try {
    // A function or symbol stringifies to undefined: report it as null.
    encoded = JSON.stringify(value === undefined ? null : value, replacer) ?? "null";
  } catch (error) {
    return { problem: describe(error) };
  }
  if (encoded.length > VALUE_LIMIT) return { problem: `return value is too large (over ${VALUE_LIMIT / 1024} KB)` };
  return { encoded };
}

async function runFunction(entry, test) {
  clock.reset();
  const call = await captured(() => entry(...buildArgs(test.args)), true);
  if (call.error) return { outcome: { ok: false, error: describe(call.error) }, stdout: call.stdout };
  const { encoded, problem } = encode(call.value);
  if (problem) return { outcome: { ok: false, error: problem }, stdout: call.stdout };
  return { outcome: { ok: true }, encoded, stdout: call.stdout };
}

// Every step in order on one fresh instance; stops at the first step that throws.
async function runSteps(Entry, test, voidMethods) {
  clock.reset();
  let instance = null;
  const encoded = [];
  let size = 2;
  let stdout = "";
  for (const [k, step] of test.steps.entries()) {
    let label;
    let run;
    if ("advance" in step) {
      label = `step ${k} (advance ${step.advance} s)`;
      run = () => clock.advanceSettling(step.advance);
    } else if (step.call === "constructor") {
      label = `step ${k} (constructor)`;
      run = () => {
        instance = new Entry(...buildArgs(step.args));
      };
    } else {
      label = `step ${k} (${step.call})`;
      run = () => {
        const method = instance?.[step.call];
        if (typeof method !== "function") throw new TypeError(`${Entry.name} has no method ${step.call}`);
        return method.apply(instance, buildArgs(step.args));
      };
    }
    const isAdvance = "advance" in step;
    const call = await captured(run, !isAdvance);
    stdout += call.stdout;
    const isMethod = !isAdvance && step.call !== "constructor" && !voidMethods.has(step.call);
    const { encoded: piece, problem } = call.error ? {} : encode(isMethod ? call.value : null);
    let error = call.error ? describe(call.error) : problem;
    if (!error && (size += piece.length + 1) > VALUE_LIMIT) {
      error = `the step results are too large (over ${VALUE_LIMIT / 1024} KB in all)`;
    }
    if (error) return { outcome: { ok: false, error: `${label}: ${error}`, step: k }, encoded: `[${encoded.join(",")}]`, stdout };
    encoded.push(piece);
  }
  return { outcome: { ok: true }, encoded: `[${encoded.join(",")}]`, stdout };
}

function isCompileError(error) {
  return error instanceof SyntaxError || /TYPESCRIPT_SYNTAX/.test(String(error?.code ?? ""));
}

async function main() {
  const job = JSON.parse(readFileSync("/src/tests.json", "utf8"));
  const load = await captured(() => import(pathToFileURL(process.argv[2]).href));
  // Code that does not load (or lacks the function) fails like a compile error:
  // every test fails, including tests that expect an error.
  if (load.error) {
    const suffix = isCompileError(load.error) ? "" : " (while loading your code)";
    emit(COMPILE_ERROR, { error: describe(load.error) + suffix });
    return;
  }
  const entry = globalThis.__hirdupEntry;
  const isClass = job.kind === "class";
  const wanted = isClass ? job.class_name : job.function;
  if (typeof entry !== "function") {
    emit(COMPILE_ERROR, { error: `${isClass ? "class" : "function"} ${wanted} is not defined` });
    return;
  }

  for (const [index, test] of job.tests.entries()) {
    const run = isClass ? await runSteps(entry, test, new Set(job.void_methods ?? [])) : await runFunction(entry, test);
    const stdout = (index === 0 ? load.stdout : "") + run.stdout;
    emit(RESULT, { index: test.index, name: test.name, ...run.outcome, stdout }, run.encoded);
  }
}

main().then(
  // Exit explicitly: timers or open handles left by the candidate must not keep the run alive.
  () => realStdoutWrite("", () => process.exit(0)),
  (error) => {
    realStderrWrite(`harness failure: ${error?.stack ?? error}\n`);
    process.exit(1);
  },
);
