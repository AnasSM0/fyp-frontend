// HirdUp C++ harness API, shared by the prebuilt harness (harness.cpp, which
// owns all JSON work through nlohmann/json) and the per-run adapter that the
// server generates around the candidate's solution.cpp.
//
// The adapter only sees the small opaque Value/Out handles below, so a run's
// compile never instantiates nlohmann/json: that keeps it near one second and
// well inside the 256 MB memory cap.
#pragma once

#include <cstddef>
#include <functional>
#include <iterator>
#include <memory>
#include <optional>
#include <stdexcept>
#include <string>
#include <string_view>
#include <tuple>
#include <type_traits>
#include <utility>
#include <vector>

namespace hirdup {

// A test argument that does not match the declared signature.
struct BadInput : std::runtime_error {
    using std::runtime_error::runtime_error;
};

// Thrown by a scripted callback on the calls it is set to fail.
struct CallbackFailure : std::runtime_error {
    using std::runtime_error::runtime_error;
};

// Read-only view of one JSON value from tests.json.
class Value {
public:
    explicit Value(const void* node) : node_(node) {}
    bool is_null() const;
    long as_long() const;  // integers (or integral floats) in range
    double as_double() const;
    std::string as_string() const;
    bool as_bool() const;
    std::size_t size() const;  // arrays
    Value at(std::size_t index) const;
    void expect_size(std::size_t count) const;  // the argument list's arity
    std::vector<std::string> keys() const;  // objects
    Value get(const std::string& key) const;  // objects; BadInput when missing
    long callback_fail_times() const;  // a {"$callback": "fails_then", ...} argument

private:
    const void* node_;
};

// Writable handle to one JSON value of the result. A handle from push() is
// valid until the next push() on the same array.
class Out {
public:
    explicit Out(void* node) : node_(node) {}
    void set_null();
    void set_bool(bool value);
    void set_int(long long value);
    void set_uint(unsigned long long value);
    void set_double(double value);  // throws for NaN and infinity
    void set_string(std::string_view value);
    void make_array();
    void make_object();
    Out push();
    Out field(const std::string& key);

private:
    void* node_;
};

// ---- return values -> JSON ------------------------------------------------------
// Generated adapters add one non-template encode() overload per object{...}
// struct; argument-dependent lookup on Out finds them from the templates below.

template <class T, class = void>
struct is_map_like : std::false_type {};
template <class T>
struct is_map_like<T, std::void_t<typename T::key_type, typename T::mapped_type>> : std::true_type {};

template <class T, class = void>
struct is_range : std::false_type {};
template <class T>
struct is_range<T, std::void_t<decltype(std::begin(std::declval<const T&>())), decltype(std::end(std::declval<const T&>()))>>
    : std::true_type {};

template <class T, class = void>
struct is_tuple_like : std::false_type {};
template <class T>
struct is_tuple_like<T, std::void_t<decltype(std::tuple_size<T>::value)>> : std::true_type {};

template <class T>
struct is_optional : std::false_type {};
template <class T>
struct is_optional<std::optional<T>> : std::true_type {};

template <class T>
inline constexpr bool dependent_false = false;

template <class T>
void encode(Out out, const T& value) {
    using U = std::decay_t<T>;
    if constexpr (std::is_same_v<U, bool>) {
        out.set_bool(value);
    } else if constexpr (std::is_same_v<U, char>) {
        out.set_string(std::string_view(&value, 1));
    } else if constexpr (std::is_integral_v<U> && std::is_signed_v<U>) {
        out.set_int(static_cast<long long>(value));
    } else if constexpr (std::is_integral_v<U>) {
        out.set_uint(static_cast<unsigned long long>(value));
    } else if constexpr (std::is_floating_point_v<U>) {
        out.set_double(static_cast<double>(value));
    } else if constexpr (std::is_same_v<U, const char*> || std::is_same_v<U, char*>) {
        if (value == nullptr) out.set_null();
        else out.set_string(value);
    } else if constexpr (std::is_convertible_v<const U&, std::string_view>) {
        out.set_string(std::string_view(value));
    } else if constexpr (std::is_same_v<U, std::nullptr_t> || std::is_same_v<U, std::nullopt_t>) {
        out.set_null();
    } else if constexpr (is_optional<U>::value) {
        if (value) encode(out, *value);
        else out.set_null();
    } else if constexpr (is_map_like<U>::value) {
        static_assert(std::is_convertible_v<const typename U::key_type&, std::string_view>,
                      "hirdup: map keys must be strings");
        out.make_object();
        for (const auto& entry : value) encode(out.field(std::string(std::string_view(entry.first))), entry.second);
    } else if constexpr (is_range<U>::value) {
        out.make_array();
        for (const auto& item : value) encode(out.push(), item);
    } else if constexpr (is_tuple_like<U>::value) {
        out.make_array();
        std::apply([&](const auto&... items) { (encode(out.push(), items), ...); }, value);
    } else {
        static_assert(dependent_false<U>, "hirdup: this return type cannot be converted to JSON");
    }
}

}  // namespace hirdup

namespace hirdup {

std::string callback_failure_message(long call, long fail_times);

// A {"$callback": "fails_then", "fail_times": N, "returns": X} argument: throws
// CallbackFailure on its first N calls, then returns X. Copies share one counter.
template <class T>
std::function<T()> fails_then(long fail_times, T value) {
    auto calls = std::make_shared<long>(0);
    return [calls, fail_times, value]() -> T {
        long call = ++*calls;
        if (call <= fail_times) throw CallbackFailure(callback_failure_message(call, fail_times));
        return value;
    };
}

}  // namespace hirdup

// The fake clock for timer questions. Time is virtual: it starts at 0 for each
// test and moves only through sleep() and the tests' advance steps, which run due
// timers in order (ties: first set, first run). It is kept in whole microseconds,
// so sums of delays never drift. (Not `clock`: <ctime> already has ::clock().)
struct Clock {
    static double now();  // seconds
    static void sleep(double seconds);
    static long set_timeout(std::function<void()> fn, double ms);  // returns an id
    static void clear_timeout(long id);
    // harness only
    static void reset();
    static void advance(double seconds);
};

// Defined by the generated adapter (the kind of question it is not for gets stubs):
// decode ``args`` (the test's or step's argument list), call the candidate's
// function, constructor or method, and encode its return value into ``out``.
void hirdup_call(const hirdup::Value& args, hirdup::Out out);
void hirdup_construct(const hirdup::Value& args);
void hirdup_invoke(const std::string& method, const hirdup::Value& args, hirdup::Out out);
