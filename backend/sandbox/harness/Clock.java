// HirdUp fake clock for timer questions, part of harness.jar (see Harness.java).
//
// Candidate code calls it as Clock.now() (seconds), Clock.sleep(seconds),
// Clock.setTimeout(runnable, ms) (returns an id) and Clock.clearTimeout(id). Time
// is virtual: it starts at 0 for each test and moves only through sleep() and the
// tests' advance steps, which run due timers in order (ties: first set, first
// run). It is kept in whole microseconds, so sums of delays never drift.

import java.util.HashSet;
import java.util.PriorityQueue;
import java.util.Set;

public final class Clock {
    static final long MAX_DELAY_US = 1_000_000_000_000_000L; // about 31 years

    private record Timer(long due, long id, Runnable fn) {}

    private static final PriorityQueue<Timer> TIMERS = new PriorityQueue<>(
        (a, b) -> a.due != b.due ? Long.compare(a.due, b.due) : Long.compare(a.id, b.id));
    private static final Set<Long> CANCELLED = new HashSet<>();
    private static long now;
    private static long nextId = 1;

    private Clock() {}

    public static double now() {
        return now / 1e6;
    }

    public static long setTimeout(Runnable fn, double ms) {
        if (fn == null) {
            throw new IllegalArgumentException("setTimeout needs a function");
        }
        long id = nextId++;
        TIMERS.add(new Timer(now + micros(ms, 1e3), id, fn));
        return id;
    }

    public static void clearTimeout(long id) {
        CANCELLED.add(id);
    }

    public static void sleep(double seconds) {
        advance(seconds);
    }

    /** Harness only: a fresh clock for the next test. */
    static void reset() {
        TIMERS.clear();
        CANCELLED.clear();
        now = 0;
        nextId = 1;
    }

    /** Moves time forward, running each due timer at its own time. */
    static void advance(double seconds) {
        long target = now + micros(seconds, 1e6);
        while (!TIMERS.isEmpty() && TIMERS.peek().due <= target) {
            Timer timer = TIMERS.poll();
            if (CANCELLED.remove(timer.id)) {
                continue;
            }
            now = Math.max(now, timer.due);
            timer.fn.run();
        }
        now = Math.max(now, target);
    }

    private static long micros(double amount, double perUnit) {
        double us = amount * perUnit;
        if (!(us > 0)) {
            return 0; // also NaN
        }
        return us >= MAX_DELAY_US ? MAX_DELAY_US : (long) Math.floor(us + 0.5);
    }
}
