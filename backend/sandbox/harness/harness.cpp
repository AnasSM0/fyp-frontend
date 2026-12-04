// HirdUp C++ harness. Built once into the image (harness.o) and linked with the
// per-run adapter, which is the generated main.cpp: it includes the candidate's
// solution.cpp and defines hirdup_call().
//
// Reads {"kind": "function", "function", "signature", "tests": [{"index", "name",
// "args": [...]}]} or {"kind": "class", "class_name", "tests": [{"index", "name",
// "steps": [{"call", "args"} | {"advance": seconds}]}]} from /src/tests.json and
// writes one line per test to the real stdout:
//   @@RESULT@@ {"index": ..., "name": ..., "ok": true, "stdout": ..., "value": ...}
//   @@RESULT@@ {"index": ..., "name": ..., "ok": false, "error": ..., "stdout": ...}
// "ok" means the call returned; pass or fail is decided on the server. A class
// test's value is a list with one entry per step (null for the constructor and
// advance steps); when step k throws, the line has "ok": false, "step": k and the
// k values before it. The candidate's fd 1 and 2 point at a capture file for the
// whole run, so its output is collected per test (truncated) and never mixes with
// result lines. Clock restarts at 0 for each test.
//
// Built with -DHIRDUP_REPORT_TOOL instead, this file is the hirdup-report tool:
// `hirdup-report <file>` prints the compiler output in <file> as one
// @@COMPILE_ERROR@@ {"error": ...} line, JSON-escaped so that candidate source
// quoted in diagnostics can never forge a result line.
#include "hirdup.hpp"
#include "json.hpp"

#include <algorithm>
#include <cmath>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cxxabi.h>
#include <fcntl.h>
#include <fstream>
#include <iostream>
#include <limits>
#include <map>
#include <pthread.h>
#include <sstream>
#include <sys/resource.h>
#include <typeinfo>
#include <unistd.h>

using nlohmann::json;

namespace {

const char* const RESULT = "@@RESULT@@ ";
const char* const COMPILE_ERROR = "@@COMPILE_ERROR@@ ";
const std::size_t STDOUT_BUDGET = 16 * 1024;  // candidate output kept across the whole run
const std::size_t VALUE_LIMIT = 16 * 1024;    // serialised return value per test
const std::size_t COMPILE_ERROR_LIMIT = 4000;
const char* const TRUNCATED = "\n... [output truncated]\n";

// Escapes everything outside printable ASCII, so U+2028 and friends cannot split
// a line on the server; invalid UTF-8 (truncated output) becomes U+FFFD.
std::string dump(const json& value) {
    return value.dump(-1, ' ', true, json::error_handler_t::replace);
}

void write_all(int fd, const std::string& data) {
    const char* cursor = data.data();
    std::size_t left = data.size();
    while (left > 0) {
        ssize_t written = write(fd, cursor, left);
        if (written <= 0) return;
        cursor += written;
        left -= static_cast<std::size_t>(written);
    }
}

const json& node(const void* p) { return *static_cast<const json*>(p); }
json& node(void* p) { return *static_cast<json*>(p); }

std::string kind(const json& value) {
    return value.is_null() ? "null" : value.type_name();
}

}  // namespace

// ---- Value / Out ------------------------------------------------------------------

namespace hirdup {

bool Value::is_null() const { return node(node_).is_null(); }

long Value::as_long() const {
    const json& v = node(node_);
    if (v.is_number_unsigned()) {
        auto n = v.get<unsigned long long>();
        if (n <= static_cast<unsigned long long>(std::numeric_limits<long>::max())) return static_cast<long>(n);
    } else if (v.is_number_integer()) {
        return static_cast<long>(v.get<long long>());
    } else if (v.is_number_float()) {
        // Range first: casting a double outside long's range is undefined behaviour.
        double d = v.get<double>();
        if (d >= -9.2e18 && d <= 9.2e18 && d == std::trunc(d)) return static_cast<long>(d);
    }
    throw BadInput("expected an int, got " + kind(v) + " " + dump(v).substr(0, 40));
}

double Value::as_double() const {
    const json& v = node(node_);
    if (!v.is_number()) throw BadInput("expected a float, got " + kind(v));
    return v.get<double>();
}

std::string Value::as_string() const {
    const json& v = node(node_);
    if (!v.is_string()) throw BadInput("expected a string, got " + kind(v));
    return v.get<std::string>();
}

bool Value::as_bool() const {
    const json& v = node(node_);
    if (!v.is_boolean()) throw BadInput("expected a bool, got " + kind(v));
    return v.get<bool>();
}

std::size_t Value::size() const {
    const json& v = node(node_);
    if (!v.is_array()) throw BadInput("expected a list, got " + kind(v));
    return v.size();
}

Value Value::at(std::size_t index) const {
    return Value(&node(node_).at(index));
}

void Value::expect_size(std::size_t count) const {
    if (size() != count) {
        throw BadInput("expected " + std::to_string(count) + " arguments, got " + std::to_string(size()));
    }
}

std::vector<std::string> Value::keys() const {
    const json& v = node(node_);
    if (!v.is_object()) throw BadInput("expected an object, got " + kind(v));
    std::vector<std::string> result;
    for (const auto& item : v.items()) result.push_back(item.key());
    return result;
}

Value Value::get(const std::string& key) const {
    const json& v = node(node_);
    if (!v.is_object()) throw BadInput("expected an object, got " + kind(v));
    auto found = v.find(key);
    if (found == v.end()) throw BadInput("missing field \"" + key + "\"");
    return Value(&*found);
}

long Value::callback_fail_times() const {
    const json& v = node(node_);
    if (!v.is_object() || !v.contains("$callback") || v.at("$callback") != "fails_then" ||
        !v.contains("fail_times") || !v.contains("returns")) {
        throw BadInput("expected a {\"$callback\": \"fails_then\", \"fail_times\", \"returns\"} argument, got " + kind(v));
    }
    return Value(&v.at("fail_times")).as_long();
}

std::string callback_failure_message(long call, long fail_times) {
    return "callback failed on call " + std::to_string(call) + " (it fails its first " +
           std::to_string(fail_times) + " calls)";
}

void Out::set_null() { node(node_) = nullptr; }
void Out::set_bool(bool value) { node(node_) = value; }
void Out::set_int(long long value) { node(node_) = value; }
void Out::set_uint(unsigned long long value) { node(node_) = value; }

void Out::set_double(double value) {
    if (value != value || value == std::numeric_limits<double>::infinity() ||
        value == -std::numeric_limits<double>::infinity()) {
        throw std::domain_error("return value contains NaN or infinity");
    }
    node(node_) = value;
}

void Out::set_string(std::string_view value) { node(node_) = std::string(value); }

void Out::make_array() {
    if (!node(node_).is_array()) node(node_) = json::array();
}

void Out::make_object() {
    if (!node(node_).is_object()) node(node_) = json::object();
}

Out Out::push() {
    make_array();
    json& array = node(node_);
    array.push_back(nullptr);
    return Out(&array.back());
}

Out Out::field(const std::string& key) {
    make_object();
    return Out(&node(node_)[key]);
}

}  // namespace hirdup

// ---- fake clock ---------------------------------------------------------------------

namespace {

const long long MAX_DELAY_US = 1000000000000000LL;  // about 31 years
long long g_now_us = 0;
long g_next_timer = 1;
std::map<std::pair<long long, long>, std::function<void()>> g_timers;  // (due, id) -> fn
std::map<long, long long> g_timer_due;  // id -> due, for clear_timeout

long long micros(double amount, double per_unit) {
    double us = amount * per_unit;
    if (!(us > 0)) return 0;  // also NaN
    return us >= static_cast<double>(MAX_DELAY_US) ? MAX_DELAY_US : static_cast<long long>(std::floor(us + 0.5));
}

}  // namespace

double Clock::now() { return static_cast<double>(g_now_us) / 1e6; }

void Clock::sleep(double seconds) { advance(seconds); }

long Clock::set_timeout(std::function<void()> fn, double ms) {
    if (!fn) throw std::invalid_argument("set_timeout needs a function");
    long id = g_next_timer++;
    long long due = g_now_us + micros(ms, 1e3);
    g_timers.emplace(std::make_pair(due, id), std::move(fn));
    g_timer_due[id] = due;
    return id;
}

void Clock::clear_timeout(long id) {
    auto found = g_timer_due.find(id);
    if (found == g_timer_due.end()) return;
    g_timers.erase(std::make_pair(found->second, id));
    g_timer_due.erase(found);
}

void Clock::reset() {
    g_timers.clear();
    g_timer_due.clear();
    g_now_us = 0;
    g_next_timer = 1;
}

void Clock::advance(double seconds) {
    long long target = g_now_us + micros(seconds, 1e6);
    while (!g_timers.empty() && g_timers.begin()->first.first <= target) {
        auto timer = g_timers.extract(g_timers.begin());
        g_timer_due.erase(timer.key().second);
        g_now_us = std::max(g_now_us, timer.key().first);
        timer.mapped()();
    }
    g_now_us = std::max(g_now_us, target);
}

#ifdef HIRDUP_REPORT_TOOL

int main(int argc, char** argv) {
    std::string text;
    if (argc > 1) {
        std::ifstream file(argv[1]);
        std::string line;
        while (std::getline(file, line)) {
            // The adapter includes solution.cpp; that wrapper line is noise for the candidate.
            if (line.rfind("In file included from main.cpp", 0) == 0) continue;
            text += line + "\n";
        }
    }
    while (!text.empty() && (text.back() == '\n' || text.back() == ' ')) text.pop_back();
    if (text.empty()) text = "compilation failed";
    if (text.size() > COMPILE_ERROR_LIMIT) text = text.substr(0, COMPILE_ERROR_LIMIT) + "\n... [truncated]";
    write_all(1, std::string(COMPILE_ERROR) + dump(json{{"error", text}}) + "\n");
    return 0;
}

#else

namespace {

int g_out_fd = -1;  // the real stdout: result lines only
int g_capture_fd = -1;  // fd 1 and 2 point here while candidate code runs
pid_t g_parent_pid = 0;
std::size_t g_budget = STDOUT_BUDGET;
json g_job;

// Written by the crash handler for the test that is running (async-signal-safe: plain write()).
std::string g_crash_prefix;
const std::string CRASH_SUFFIX = "\"}\n";

const char* describe_signal(int sig) {
    switch (sig) {
        case SIGSEGV: return "segmentation fault (SIGSEGV)";
        case SIGBUS: return "bus error (SIGBUS)";
        case SIGFPE: return "arithmetic error, e.g. division by zero (SIGFPE)";
        case SIGILL: return "illegal instruction (SIGILL)";
        case SIGABRT: return "aborted (SIGABRT)";
        default: return "fatal signal";
    }
}

void on_crash(int sig) {
    if (getpid() == g_parent_pid && !g_crash_prefix.empty()) {
        const char* what = describe_signal(sig);
        (void)!write(g_out_fd, g_crash_prefix.data(), g_crash_prefix.size());
        (void)!write(g_out_fd, what, std::strlen(what));
        (void)!write(g_out_fd, CRASH_SUFFIX.data(), CRASH_SUFFIX.size());
    }
    _exit(128 + sig);
}

void install_crash_handlers() {
    static char alt_stack[64 * 1024];  // stack overflows need somewhere to run the handler
    stack_t stack{};
    stack.ss_sp = alt_stack;
    stack.ss_size = sizeof alt_stack;
    sigaltstack(&stack, nullptr);
    struct sigaction action {};
    action.sa_handler = on_crash;
    action.sa_flags = SA_ONSTACK;
    sigemptyset(&action.sa_mask);
    for (int sig : {SIGSEGV, SIGBUS, SIGFPE, SIGILL, SIGABRT}) sigaction(sig, &action, nullptr);
}

void flush_candidate_streams() {
    std::cout.flush();
    std::cerr.flush();
    std::clog.flush();
    std::fflush(stdout);
    std::fflush(stderr);
}

// What the candidate printed since the last call, against the run-wide budget.
std::string take_captured() {
    flush_candidate_streams();
    off_t size = lseek(g_capture_fd, 0, SEEK_END);
    std::string text;
    if (size > 0) {
        std::size_t want = std::min(static_cast<std::size_t>(size), g_budget);
        text.resize(want);
        ssize_t got = want ? pread(g_capture_fd, &text[0], want, 0) : 0;
        text.resize(got > 0 ? static_cast<std::size_t>(got) : 0);
        g_budget -= text.size();
        if (static_cast<std::size_t>(size) > text.size()) text += TRUNCATED;
    }
    if (ftruncate(g_capture_fd, 0) != 0) {
        // the capture file is on tmpfs; nothing useful to do if this fails
    }
    lseek(g_capture_fd, 0, SEEK_SET);
    return text;
}

std::string describe_exception(const std::exception& error) {
    int status = 0;
    char* name = abi::__cxa_demangle(typeid(error).name(), nullptr, nullptr, &status);
    std::string type = status == 0 && name ? name : typeid(error).name();
    std::free(name);
    return type + ": " + error.what();
}

void emit(const json& payload, const std::string* encoded_value = nullptr) {
    std::string line = dump(payload);
    if (encoded_value) line = line.substr(0, line.size() - 1) + ",\"value\":" + *encoded_value + "}";
    write_all(g_out_fd, RESULT + line + "\n");
}

// The crash handler's line for the step (or call) that is running.
void set_crash_prefix(const json& test, const std::string& label) {
    std::string head = dump(json{{"index", test.at("index")}, {"name", test.at("name")}, {"ok", false}, {"stdout", ""}});
    head.pop_back();
    std::string error = dump(json(label + "crashed: "));
    error.pop_back();  // the closing quote: the signal's description follows
    g_crash_prefix = RESULT + head + ",\"error\":" + error;
}

// Runs ``body``; the error message when it throws, else empty.
template <class Body>
std::string attempt(Body body) {
    try {
        body();
        return "";
    } catch (const hirdup::BadInput& bad) {
        return std::string("bad test input: ") + bad.what();
    } catch (const std::exception& thrown) {
        return describe_exception(thrown);
    } catch (...) {
        return "an exception that is not a std::exception was thrown";
    }
}

void run_call(const json& test, json& payload) {
    set_crash_prefix(test, "");
    json value;
    std::string error = attempt([&] { hirdup_call(hirdup::Value(&test.at("args")), hirdup::Out(&value)); });
    if (getpid() != g_parent_pid) _exit(0);  // a fork of the candidate's: never report twice
    g_crash_prefix.clear();

    payload["stdout"] = take_captured();
    if (!error.empty()) {
        payload["error"] = error;
        emit(payload);
        return;
    }
    std::string encoded = dump(value);
    if (encoded.size() > VALUE_LIMIT) {
        payload["error"] = "return value is too large (over " + std::to_string(VALUE_LIMIT / 1024) + " KB)";
        emit(payload);
        return;
    }
    payload["ok"] = true;
    emit(payload, &encoded);
}

// Every step in order on one fresh instance; stops at the first step that throws.
void run_steps(const json& test, json& payload) {
    const json& steps = test.at("steps");
    std::string values = "[";
    std::string error;
    long failed = -1;
    for (std::size_t k = 0; k < steps.size(); ++k) {
        const json& step = steps.at(k);
        bool advance = step.contains("advance");
        std::string call = advance ? "" : step.at("call").get<std::string>();
        std::string label = "step " + std::to_string(k) +
                            (advance ? " (advance " + dump(step.at("advance")) + " s)" : " (" + call + ")");
        set_crash_prefix(test, label + " ");
        json value;
        std::string problem = attempt([&] {
            if (advance) Clock::advance(step.at("advance").get<double>());
            else if (call == "constructor") hirdup_construct(hirdup::Value(&step.at("args")));
            else hirdup_invoke(call, hirdup::Value(&step.at("args")), hirdup::Out(&value));
        });
        if (getpid() != g_parent_pid) _exit(0);
        std::string piece;
        if (problem.empty()) {
            piece = dump(value);
            if (values.size() + piece.size() + 2 > VALUE_LIMIT) {
                problem = "the step results are too large (over " + std::to_string(VALUE_LIMIT / 1024) + " KB in all)";
            }
        }
        if (!problem.empty()) {
            error = label + ": " + problem;
            failed = static_cast<long>(k);
            break;
        }
        values += (k == 0 ? "" : ",") + piece;
    }
    values += "]";
    g_crash_prefix.clear();

    payload["stdout"] = take_captured();
    if (failed >= 0) {
        payload["error"] = error;
        payload["step"] = failed;
    } else {
        payload["ok"] = true;
    }
    emit(payload, &values);
}

void run_one(const json& test) {
    Clock::reset();
    json payload = {{"index", test.at("index")}, {"name", test.at("name")}, {"ok", false}};
    if (test.contains("steps")) run_steps(test, payload);
    else run_call(test, payload);
}

void* run_all(void*) {
    install_crash_handlers();
    for (const json& test : g_job.at("tests")) run_one(test);
    return nullptr;
}

}  // namespace

int main(int argc, char** argv) {
    g_parent_pid = getpid();
    g_out_fd = dup(1);
    int saved_err = dup(2);
    int devnull = open("/dev/null", O_RDONLY);
    if (devnull >= 0) dup2(devnull, 0);

    std::ifstream file(argc > 1 ? argv[1] : "/src/tests.json");
    try {
        g_job = json::parse(file);
    } catch (const std::exception& error) {
        write_all(saved_err, std::string("harness: cannot read tests.json: ") + error.what() + "\n");
        return 2;
    }

    // Candidate output goes to a file on the /work tmpfs, capped at 1 MB
    // (writes past that fail instead of raising SIGXFSZ).
    g_capture_fd = open("/work/hirdup-capture", O_RDWR | O_CREAT | O_TRUNC, 0600);
    if (g_capture_fd < 0) {
        write_all(saved_err, "harness: cannot open the capture file\n");
        return 2;
    }
    std::signal(SIGXFSZ, SIG_IGN);
    struct rlimit fsize {1 << 20, 1 << 20};
    setrlimit(RLIMIT_FSIZE, &fsize);
    flush_candidate_streams();  // output from static initialisers stays on the real stdout
    dup2(g_capture_fd, 1);
    dup2(g_capture_fd, 2);

    // Tests run on a thread with a 64 MB stack: deep recursion works, and a runaway
    // one overflows (a reported crash) long before it reaches the memory cap.
    pthread_attr_t attr;
    pthread_attr_init(&attr);
    pthread_attr_setstacksize(&attr, 64UL << 20);
    pthread_t worker;
    if (pthread_create(&worker, &attr, run_all, nullptr) != 0) {
        write_all(saved_err, "harness: cannot start the test thread\n");
        return 2;
    }
    pthread_join(worker, nullptr);
    // Skip static destructors and atexit handlers: the candidate's globals must not
    // run (or print, or crash) after the results are written.
    _exit(0);
}

#endif
