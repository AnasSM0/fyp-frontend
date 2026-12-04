// HirdUp Java harness. Compiled into the image (/opt/hirdup/harness.jar) and run as
//
//     java $HIRDUP_JAVA_FLAGS -cp /opt/hirdup/harness.jar Harness /work/src /work/classes 10 5
//
// It compiles the candidate's Solution.java (a class question: <ClassName>.java) with
// the server-generated HirdupCall.java in-process (javax.tools, saving a second JVM
// start) within the compile budget, loads them, and runs every test from tests.json
// within the run budget. The server's HirdupCall decodes each test's JSON arguments
// into the declared Java types and calls the candidate's method (a class question:
// HirdupCall.construct and HirdupCall.invoke on one instance per test).
//
// Reads {"kind": "function", "function", "signature", "tests": [{"index", "name",
// "args": [...]}]} or {"kind": "class", "class_name", "tests": [{"index", "name",
// "steps": [{"call", "args"} | {"advance": seconds}]}]} from <src>/tests.json and
// writes one line per test to the real stdout:
//   @@RESULT@@ {"index": ..., "name": ..., "ok": true, "stdout": ..., "value": ...}
//   @@RESULT@@ {"index": ..., "name": ..., "ok": false, "error": ..., "stdout": ...}
// or, when the code does not compile or load, one @@COMPILE_ERROR@@ {"error": ...}.
// "ok" means the call returned; pass or fail is decided on the server. A class
// test's value is a list with one entry per step (null for the constructor and
// advance steps); when step k throws, the line has "ok": false, "step": k and the
// k values before it. System.out and System.err are captured per test (truncated)
// and never mix with results. Clock (Clock.java) restarts at 0 for each test.
//
// Also holds the minimal JSON reader and writer the harness needs.

import java.io.FileDescriptor;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.PrintStream;
import java.io.StringWriter;
import java.lang.reflect.Array;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.RecordComponent;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.OptionalDouble;
import java.util.OptionalInt;
import java.util.OptionalLong;
import java.util.function.Supplier;
import javax.tools.JavaCompiler;
import javax.tools.JavaFileObject;
import javax.tools.StandardJavaFileManager;
import javax.tools.ToolProvider;

public final class Harness {
    static final String RESULT = "@@RESULT@@ ";
    static final String COMPILE_ERROR = "@@COMPILE_ERROR@@ ";
    static final int STDOUT_BUDGET = 16 * 1024; // candidate output kept across the whole run
    static final int VALUE_LIMIT = 16 * 1024; // serialised return value per test
    static final int COMPILE_ERROR_LIMIT = 4000;
    static final int MAX_DEPTH = 500;
    static final String TRUNCATED = "\n... [output truncated]\n";
    static final long TEST_STACK_BYTES = 64L << 20;

    private static final FileOutputStream REAL_OUT = new FileOutputStream(FileDescriptor.out);
    private static final Capture CAPTURE = new Capture();
    private static volatile long deadline;
    private static volatile boolean compiling = true;
    private static Thread watchdog;

    private Harness() {}

    /** A test argument that does not match the declared signature. */
    public static final class BadInput extends RuntimeException {
        public BadInput(String message) {
            super(message);
        }
    }

    /** Thrown by a scripted callback on the calls it is set to fail. */
    public static final class CallbackFailure extends RuntimeException {
        public CallbackFailure(String message) {
            super(message);
        }
    }

    /** One test's outcome: the encoded value (null when there is none), or an error at a step (-1: no step). */
    private record Outcome(String value, String error, int step) {}

    // ---- entry point ---------------------------------------------------------------

    public static void main(String[] argv) throws Exception {
        Path src = Paths.get(argv[0]);
        Path classes = Paths.get(argv[1]);
        long compileLimitMs = Long.parseLong(argv[2]) * 1000;
        long runLimitMs = Long.parseLong(argv[3]) * 1000;
        System.setIn(new java.io.ByteArrayInputStream(new byte[0]));

        startWatchdog(compileLimitMs);
        @SuppressWarnings("unchecked")
        Map<String, Object> job = (Map<String, Object>) new Reader(Files.readString(src.resolve("tests.json"))).read();
        boolean isClass = "class".equals(job.get("kind"));
        String mainClass = isClass ? String.valueOf(job.get("class_name")) : "Solution";
        String errors = compile(src, classes, mainClass + ".java");
        if (errors != null) {
            emitLine(COMPILE_ERROR + "{\"error\":" + quote(truncate(errors, COMPILE_ERROR_LIMIT)) + "}");
            halt(0);
        }

        PrintStream captured = new PrintStream(CAPTURE, true, StandardCharsets.UTF_8);
        System.setOut(captured);
        System.setErr(captured);
        // From here on the run budget applies: a static initialiser that never ends is a timeout.
        compiling = false;
        deadline = System.nanoTime() + runLimitMs * 1_000_000L;
        watchdog.interrupt();
        Method call;
        Method construct;
        Method invoke;
        try {
            URLClassLoader loader = new URLClassLoader(new URL[] {classes.toUri().toURL()}, Harness.class.getClassLoader());
            Class.forName(mainClass, true, loader); // static initialisers run (and fail) here
            Class<?> adapter = Class.forName("HirdupCall", true, loader);
            call = isClass ? null : adapter.getMethod("call", List.class);
            construct = isClass ? adapter.getMethod("construct", List.class) : null;
            invoke = isClass ? adapter.getMethod("invoke", String.class, List.class) : null;
        } catch (Throwable error) {
            Throwable cause = error instanceof ExceptionInInitializerError && error.getCause() != null ? error.getCause() : error;
            emitLine(COMPILE_ERROR + "{\"error\":" + quote(cause + " (while loading your code)") + "}");
            halt(0);
            return;
        }

        @SuppressWarnings("unchecked")
        List<Object> tests = (List<Object>) job.get("tests");
        String firstStdout = CAPTURE.take(); // output from static initialisers
        Thread runner = new Thread(null, () -> runAll(call, construct, invoke, tests, firstStdout), "hirdup-tests", TEST_STACK_BYTES);
        runner.start();
        runner.join();
        halt(0); // leftover candidate threads must not keep the JVM alive
    }

    private static void halt(int status) {
        Runtime.getRuntime().halt(status);
    }

    // The run's wall clock: a compile that overruns is a compile error, a run that
    // overruns ends with exit status 124 (what timeout(1) reports).
    private static void startWatchdog(long compileLimitMs) {
        deadline = System.nanoTime() + compileLimitMs * 1_000_000L;
        watchdog = new Thread(() -> {
            while (true) {
                long left = deadline - System.nanoTime();
                if (left <= 0) {
                    if (compiling) {
                        emitLine(COMPILE_ERROR + "{\"error\":" + quote("Compilation took longer than " + compileLimitMs / 1000 + " s") + "}");
                        halt(0);
                    }
                    halt(124);
                }
                try {
                    Thread.sleep(Math.max(1, left / 1_000_000L));
                } catch (InterruptedException woken) {
                    // the deadline changed; re-read it
                }
            }
        }, "hirdup-watchdog");
        watchdog.setDaemon(true);
        watchdog.start();
    }

    /** Compiler output with the work directory removed, or null when it compiled. */
    private static String compile(Path src, Path classes, String sourceFile) throws IOException {
        Files.createDirectories(classes);
        JavaCompiler javac = ToolProvider.getSystemJavaCompiler();
        StringWriter log = new StringWriter();
        try (StandardJavaFileManager files = javac.getStandardFileManager(null, Locale.ROOT, StandardCharsets.UTF_8)) {
            Iterable<? extends JavaFileObject> units = files.getJavaFileObjects(
                src.resolve(sourceFile).toFile(), src.resolve("HirdupCall.java").toFile());
            List<String> options = List.of(
                "-d", classes.toString(),
                "-cp", System.getProperty("java.class.path"),
                "-proc:none", "-implicit:none", "-encoding", "UTF-8",
                "-nowarn", "-Xlint:none", "-Xmaxerrs", "10");
            boolean ok = javac.getTask(log, files, null, options, null, units).call();
            if (ok) {
                return null;
            }
        }
        String text = log.toString().replace(src.toAbsolutePath() + "/", "").replace(src + "/", "").strip();
        return text.isEmpty() ? "compilation failed" : text;
    }

    @SuppressWarnings("unchecked")
    private static void runAll(Method call, Method construct, Method invoke, List<Object> tests, String firstStdout) {
        String pending = firstStdout;
        for (Object item : tests) {
            Map<String, Object> test = (Map<String, Object>) item;
            Clock.reset();
            Outcome outcome = construct != null
                ? runSteps(construct, invoke, (List<Object>) test.get("steps"))
                : runCall(call, test.get("args"));
            String stdout = pending + CAPTURE.take();
            pending = "";
            StringBuilder line = new StringBuilder(RESULT)
                .append("{\"index\":").append(test.get("index"))
                .append(",\"name\":").append(quote(String.valueOf(test.get("name"))))
                .append(",\"stdout\":").append(quote(stdout));
            if (outcome.error() == null) {
                line.append(",\"ok\":true,\"value\":").append(outcome.value());
            } else {
                line.append(",\"ok\":false,\"error\":").append(quote(outcome.error()));
                if (outcome.step() >= 0) {
                    line.append(",\"step\":").append(outcome.step()).append(",\"value\":").append(outcome.value());
                }
            }
            emitLine(line.append('}').toString());
        }
    }

    private static Outcome runCall(Method call, Object args) {
        Object value;
        try {
            value = call.invoke(null, args);
        } catch (Throwable thrown) {
            return new Outcome(null, describeThrown(thrown), -1);
        }
        try {
            return new Outcome(write(value), null, -1);
        } catch (Throwable unwritable) {
            return new Outcome(null, describeUnwritable(unwritable), -1);
        }
    }

    /** Every step in order on one fresh instance; stops at the first step that throws. */
    @SuppressWarnings("unchecked")
    private static Outcome runSteps(Method construct, Method invoke, List<Object> steps) {
        StringBuilder values = new StringBuilder("[");
        for (int k = 0; k < steps.size(); k++) {
            Map<String, Object> step = (Map<String, Object>) steps.get(k);
            boolean advance = step.containsKey("advance");
            boolean constructor = !advance && "constructor".equals(step.get("call"));
            String label = "step " + k + (advance ? " (advance " + step.get("advance") + " s)" : " (" + step.get("call") + ")");
            Object value = null;
            String piece;
            try {
                if (advance) {
                    Clock.advance(toDouble(step.get("advance")));
                } else if (constructor) {
                    construct.invoke(null, step.get("args"));
                } else {
                    value = invoke.invoke(null, step.get("call"), step.get("args"));
                }
            } catch (Throwable thrown) {
                return new Outcome(values + "]", label + ": " + describeThrown(thrown), k);
            }
            try {
                piece = write(value);
            } catch (Throwable unwritable) {
                return new Outcome(values + "]", label + ": " + describeUnwritable(unwritable), k);
            }
            if (values.length() + piece.length() + 2 > VALUE_LIMIT) {
                return new Outcome(values + "]", label + ": the step results are too large (over "
                    + VALUE_LIMIT / 1024 + " KB in all)", k);
            }
            values.append(k == 0 ? "" : ",").append(piece);
        }
        return new Outcome(values.append(']').toString(), null, -1);
    }

    private static String describeThrown(Throwable thrown) {
        Throwable cause = thrown instanceof InvocationTargetException && thrown.getCause() != null ? thrown.getCause() : thrown;
        return cause instanceof BadInput ? "bad test input: " + cause.getMessage() : safeText(cause);
    }

    private static String describeUnwritable(Throwable unwritable) {
        return unwritable instanceof IllegalArgumentException ? safeMessage(unwritable) : safeText(unwritable);
    }

    // A candidate's exception may override toString or getMessage to throw.
    private static String safeText(Throwable thrown) {
        try {
            return String.valueOf(thrown);
        } catch (Throwable broken) {
            return thrown.getClass().getName() + " (its message could not be read)";
        }
    }

    private static String safeMessage(Throwable thrown) {
        try {
            return thrown.getMessage();
        } catch (Throwable broken) {
            return thrown.getClass().getName() + " (its message could not be read)";
        }
    }

    private static synchronized void emitLine(String line) {
        try {
            REAL_OUT.write((line + "\n").getBytes(StandardCharsets.UTF_8));
            REAL_OUT.flush();
        } catch (IOException ignored) {
            // the server stopped reading; nothing left to report to
        }
    }

    private static String truncate(String text, int limit) {
        return text.length() <= limit ? text : text.substring(0, limit) + "\n... [truncated]";
    }

    /** Collects candidate output against a run-wide budget. */
    private static final class Capture extends OutputStream {
        private final java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
        private int budget = STDOUT_BUDGET;
        private boolean truncated;

        @Override
        public synchronized void write(int b) {
            write(new byte[] {(byte) b}, 0, 1);
        }

        @Override
        public synchronized void write(byte[] data, int offset, int length) {
            int room = Math.min(length, budget);
            bytes.write(data, offset, room);
            budget -= room;
            truncated |= room < length;
        }

        synchronized String take() {
            String text = bytes.toString(StandardCharsets.UTF_8) + (truncated ? TRUNCATED : "");
            bytes.reset();
            truncated = false;
            return text;
        }
    }

    // ---- argument decoding (called by the generated HirdupCall) ---------------------

    public static void arity(List<Object> args, int count) {
        if (args == null || args.size() != count) {
            throw new BadInput("expected " + count + " arguments, got " + (args == null ? "none" : args.size()));
        }
    }

    /** Grammar ``int`` is a 64-bit integer (Java long), as in every other language. */
    public static long toLong(Object value) {
        if (value instanceof Long n) {
            return n;
        }
        // Range first: a double outside long's range would be clamped silently.
        if (value instanceof Double d && d >= -9.2e18 && d <= 9.2e18 && d == Math.rint(d)) {
            return d.longValue();
        }
        throw new BadInput("expected an int, got " + describe(value));
    }

    public static double toDouble(Object value) {
        if (value instanceof Number n) {
            return n.doubleValue();
        }
        throw new BadInput("expected a float, got " + describe(value));
    }

    public static String toStr(Object value) {
        if (value instanceof String s) {
            return s;
        }
        throw new BadInput("expected a string, got " + describe(value));
    }

    public static boolean toBool(Object value) {
        if (value instanceof Boolean b) {
            return b;
        }
        throw new BadInput("expected a bool, got " + describe(value));
    }

    @SuppressWarnings("unchecked")
    public static List<Object> toList(Object value) {
        if (value instanceof List<?> list) {
            return (List<Object>) list;
        }
        throw new BadInput("expected a list, got " + describe(value));
    }

    @SuppressWarnings("unchecked")
    public static Map<String, Object> toMap(Object value) {
        if (value instanceof Map<?, ?> map) {
            return (Map<String, Object>) map;
        }
        throw new BadInput("expected an object, got " + describe(value));
    }

    public static Object field(Map<String, Object> object, String name) {
        if (!object.containsKey(name)) {
            throw new BadInput("missing field \"" + name + "\"");
        }
        return object.get(name);
    }

    // ---- scripted callbacks (called by the generated HirdupCall) ----------------------

    /** The ``returns`` value of a ``{"$callback": "fails_then", ...}`` argument. */
    public static Object callbackReturns(Object value) {
        return callbackSpec(value).get("returns");
    }

    /** A Supplier that throws CallbackFailure on its first ``fail_times`` calls, then returns ``returns``. */
    public static <T> Supplier<T> failsThen(Object value, T returns) {
        long failTimes = toLong(callbackSpec(value).get("fail_times"));
        long[] calls = {0};
        return () -> {
            calls[0]++;
            if (calls[0] <= failTimes) {
                throw new CallbackFailure("callback failed on call " + calls[0] + " (it fails its first " + failTimes + " calls)");
            }
            return returns;
        };
    }

    private static Map<String, Object> callbackSpec(Object value) {
        if (value instanceof Map<?, ?> map && "fails_then".equals(map.get("$callback")) && map.containsKey("fail_times")
            && map.containsKey("returns")) {
            return toMap(value);
        }
        throw new BadInput("expected a {\"$callback\": \"fails_then\", \"fail_times\", \"returns\"} argument, got " + describe(value));
    }

    private static String describe(Object value) {
        if (value == null) {
            return "null";
        }
        String text = String.valueOf(value);
        return value.getClass().getSimpleName() + " " + (text.length() > 40 ? text.substring(0, 40) + "..." : text);
    }

    // ---- JSON writer -----------------------------------------------------------------

    /** JSON for a returned value; IllegalArgumentException when it has no JSON form or is too large. */
    static String write(Object value) throws ReflectiveOperationException {
        StringBuilder out = new StringBuilder();
        write(value, out, 0);
        return out.toString();
    }

    private static void write(Object value, StringBuilder out, int depth) throws ReflectiveOperationException {
        if (depth > MAX_DEPTH) {
            throw new IllegalArgumentException("return value is nested too deeply (or refers to itself)");
        }
        if (out.length() > VALUE_LIMIT) {
            throw new IllegalArgumentException("return value is too large (over " + VALUE_LIMIT / 1024 + " KB)");
        }
        if (value == null) {
            out.append("null");
        } else if (value instanceof Boolean || value instanceof Integer || value instanceof Long
            || value instanceof Short || value instanceof Byte || value instanceof BigInteger) {
            out.append(value);
        } else if (value instanceof Double || value instanceof Float) {
            double d = ((Number) value).doubleValue();
            if (Double.isNaN(d) || Double.isInfinite(d)) {
                throw new IllegalArgumentException("return value contains NaN or infinity");
            }
            out.append(value); // shortest repr that reads back exactly, e.g. 0.30000000000000004
        } else if (value instanceof BigDecimal decimal) {
            out.append(decimal.toString());
        } else if (value instanceof Number number) {
            out.append(number.longValue() == number.doubleValue() ? Long.toString(number.longValue()) : Double.toString(number.doubleValue()));
        } else if (value instanceof CharSequence || value instanceof Character || value instanceof Enum<?>) {
            out.append(quote(value instanceof Enum<?> e ? e.name() : value.toString()));
        } else if (value instanceof Optional<?> optional) {
            write(optional.orElse(null), out, depth + 1);
        } else if (value instanceof OptionalInt o) {
            out.append(o.isPresent() ? Integer.toString(o.getAsInt()) : "null");
        } else if (value instanceof OptionalLong o) {
            out.append(o.isPresent() ? Long.toString(o.getAsLong()) : "null");
        } else if (value instanceof OptionalDouble o) {
            write(o.isPresent() ? (Object) o.getAsDouble() : null, out, depth + 1);
        } else if (value instanceof Map<?, ?> map) {
            out.append('{');
            boolean first = true;
            for (Map.Entry<?, ?> entry : map.entrySet()) {
                if (!first) {
                    out.append(',');
                }
                first = false;
                out.append(quote(String.valueOf(entry.getKey()))).append(':');
                write(entry.getValue(), out, depth + 1);
            }
            out.append('}');
        } else if (value instanceof Iterable<?> items) {
            out.append('[');
            boolean first = true;
            for (Object item : items) {
                if (!first) {
                    out.append(',');
                }
                first = false;
                write(item, out, depth + 1);
            }
            out.append(']');
        } else if (value.getClass().isArray()) {
            out.append('[');
            int length = Array.getLength(value);
            for (int i = 0; i < length; i++) {
                if (i > 0) {
                    out.append(',');
                }
                write(Array.get(value, i), out, depth + 1);
            }
            out.append(']');
        } else if (value.getClass().isRecord()) {
            out.append('{');
            RecordComponent[] components = value.getClass().getRecordComponents();
            for (int i = 0; i < components.length; i++) {
                if (i > 0) {
                    out.append(',');
                }
                Method accessor = components[i].getAccessor();
                accessor.setAccessible(true); // records are package-private and live in another loader
                out.append(quote(components[i].getName())).append(':');
                write(accessor.invoke(value), out, depth + 1);
            }
            out.append('}');
        } else {
            throw new IllegalArgumentException("return value of type " + value.getClass().getName() + " cannot be converted to JSON");
        }
    }

    /** A JSON string literal; everything outside printable ASCII is \\u-escaped. */
    static String quote(String text) {
        StringBuilder out = new StringBuilder(text.length() + 2).append('"');
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            switch (c) {
                case '"' -> out.append("\\\"");
                case '\\' -> out.append("\\\\");
                case '\n' -> out.append("\\n");
                case '\r' -> out.append("\\r");
                case '\t' -> out.append("\\t");
                default -> {
                    if (c < 0x20 || c > 0x7e) {
                        out.append(String.format("\\u%04x", (int) c));
                    } else {
                        out.append(c);
                    }
                }
            }
        }
        return out.append('"').toString();
    }

    // ---- JSON reader -----------------------------------------------------------------

    /** Parses tests.json into null, Boolean, Long, BigInteger, Double, String, List and LinkedHashMap. */
    static final class Reader {
        private final String text;
        private int pos;

        Reader(String text) {
            this.text = text;
        }

        Object read() {
            Object value = value();
            skipSpace();
            if (pos != text.length()) {
                throw error("trailing characters");
            }
            return value;
        }

        private Object value() {
            skipSpace();
            if (pos >= text.length()) {
                throw error("unexpected end");
            }
            char c = text.charAt(pos);
            switch (c) {
                case '{':
                    return object();
                case '[':
                    return array();
                case '"':
                    return string();
                case 't':
                    return literal("true", Boolean.TRUE);
                case 'f':
                    return literal("false", Boolean.FALSE);
                case 'n':
                    return literal("null", null);
                default:
                    return number();
            }
        }

        private Map<String, Object> object() {
            Map<String, Object> map = new LinkedHashMap<>();
            pos++;
            skipSpace();
            if (peek() == '}') {
                pos++;
                return map;
            }
            while (true) {
                skipSpace();
                String key = string();
                skipSpace();
                expect(':');
                map.put(key, value());
                skipSpace();
                if (peek() == ',') {
                    pos++;
                } else {
                    expect('}');
                    return map;
                }
            }
        }

        private List<Object> array() {
            List<Object> list = new ArrayList<>();
            pos++;
            skipSpace();
            if (peek() == ']') {
                pos++;
                return list;
            }
            while (true) {
                list.add(value());
                skipSpace();
                if (peek() == ',') {
                    pos++;
                } else {
                    expect(']');
                    return list;
                }
            }
        }

        private String string() {
            expect('"');
            StringBuilder out = new StringBuilder();
            while (true) {
                if (pos >= text.length()) {
                    throw error("unterminated string");
                }
                char c = text.charAt(pos++);
                if (c == '"') {
                    return out.toString();
                }
                if (c != '\\') {
                    out.append(c);
                    continue;
                }
                char e = text.charAt(pos++);
                switch (e) {
                    case 'n' -> out.append('\n');
                    case 't' -> out.append('\t');
                    case 'r' -> out.append('\r');
                    case 'b' -> out.append('\b');
                    case 'f' -> out.append('\f');
                    case 'u' -> {
                        out.append((char) Integer.parseInt(text.substring(pos, pos + 4), 16));
                        pos += 4;
                    }
                    default -> out.append(e); // \" \\ \/
                }
            }
        }

        private Object number() {
            int start = pos;
            boolean decimal = false;
            while (pos < text.length() && "+-0123456789.eE".indexOf(text.charAt(pos)) >= 0) {
                decimal |= ".eE".indexOf(text.charAt(pos)) >= 0;
                pos++;
            }
            String token = text.substring(start, pos);
            if (token.isEmpty()) {
                throw error("unexpected character");
            }
            if (decimal) {
                return Double.parseDouble(token);
            }
            BigInteger big = new BigInteger(token);
            return big.bitLength() < 64 ? (Object) big.longValue() : big;
        }

        private Object literal(String word, Object value) {
            if (!text.startsWith(word, pos)) {
                throw error("bad literal");
            }
            pos += word.length();
            return value;
        }

        private void skipSpace() {
            while (pos < text.length() && Character.isWhitespace(text.charAt(pos))) {
                pos++;
            }
        }

        private char peek() {
            return pos < text.length() ? text.charAt(pos) : '\0';
        }

        private void expect(char c) {
            if (peek() != c) {
                throw error("expected '" + c + "'");
            }
            pos++;
        }

        private IllegalArgumentException error(String message) {
            return new IllegalArgumentException("tests.json: " + message + " at " + pos);
        }
    }
}
