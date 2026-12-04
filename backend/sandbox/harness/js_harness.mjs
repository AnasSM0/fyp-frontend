// HirdUp JavaScript/TypeScript harness: node js_harness.mjs /src/solution.mjs
// (TypeScript: node --experimental-strip-types js_harness.mjs /src/solution.mts)
//
// Reads {"function", "signature", "tests": [{"index", "name", "args": [...]}]} from
// /src/tests.json and prints one line per test on the real stdout:
//   @@RESULT@@ {"index": ..., "name": ..., "ok": true, "value": ..., "stdout": ...}
//   @@RESULT@@ {"index": ..., "name": ..., "ok": false, "error": ..., "stdout": ...}
// or, when the solution does not load (syntax error, error at import, function
// missing), one line @@COMPILE_ERROR@@ {"error": ...}.
// "ok" means the call returned; pass or fail is decided on the server. The
// server appends `globalThis.__hirdupEntry = <function>` to the solution, so it
// loads whether or not the candidate wrote `export`.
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

async function captured(fn) {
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
    value = await fn();
  } catch (caught) {
    error = caught ?? new Error("undefined was thrown");
  } finally {
    process.stdout.write = realStdoutWrite;
    process.stderr.write = realStderrWrite;
  }
  return { value, error, stdout: parts.join("") + (truncated ? TRUNCATED : "") };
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
  if (typeof entry !== "function") {
    emit(COMPILE_ERROR, { error: `function ${job.function} is not defined` });
    return;
  }

  job.tests.forEach((test, index) => (test.stdout = index === 0 ? load.stdout : ""));
  for (const test of job.tests) {
    const call = await captured(() => entry(...test.args));
    const stdout = test.stdout + call.stdout;
    if (call.error) {
      emit(RESULT, { index: test.index, name: test.name, ok: false, error: describe(call.error), stdout });
      continue;
    }
    let encoded;
    try {
      // A function or symbol stringifies to undefined: report it as null.
      encoded = JSON.stringify(call.value === undefined ? null : call.value, replacer) ?? "null";
    } catch (error) {
      emit(RESULT, { index: test.index, name: test.name, ok: false, error: describe(error), stdout });
      continue;
    }
    if (encoded.length > VALUE_LIMIT) {
      emit(RESULT, { index: test.index, name: test.name, ok: false, error: `return value is too large (over ${VALUE_LIMIT / 1024} KB)`, stdout });
      continue;
    }
    emit(RESULT, { index: test.index, name: test.name, ok: true, stdout }, encoded);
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
