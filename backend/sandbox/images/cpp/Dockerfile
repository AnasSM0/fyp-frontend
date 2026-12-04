# HirdUp code runner: C++17 with GCC 13. Build context: backend/sandbox
# (scripts/build_sandbox_images.py). The JSON side of the harness (nlohmann/json,
# vendored with its MIT licence) is compiled here into harness.o, with a
# precompiled <bits/stdc++.h>, so a run only compiles the candidate's code and the
# generated adapter (about a second, inside 256 MB). Candidate files arrive per run
# in /src (a link into the /work tmpfs); the root filesystem is read-only at run time.
FROM gcc:13
# The precompiled header is only used with exactly these flags.
ENV HOME=/work \
    TMPDIR=/work \
    HIRDUP_CXXFLAGS="-std=c++17 -O2 -pipe"
COPY harness/vendor/json.hpp harness/vendor/LICENSE.MIT /opt/hirdup/vendor/
COPY harness/hirdup.hpp harness/harness.cpp /opt/hirdup/
RUN cd /opt/hirdup \
 && printf '#include <bits/stdc++.h>\n' > hirdup_pch.hpp \
 && g++ $HIRDUP_CXXFLAGS -x c++-header -o hirdup_pch.hpp.gch hirdup_pch.hpp \
 && g++ $HIRDUP_CXXFLAGS -I/opt/hirdup/vendor -c -o harness.o harness.cpp \
 && g++ $HIRDUP_CXXFLAGS -I/opt/hirdup/vendor -DHIRDUP_REPORT_TOOL -o hirdup-report harness.cpp \
 && rm harness.cpp \
 && chmod -R a+rX /opt/hirdup
# /work must not exist in the image: the run-time tmpfs then mounts world-writable (1777).
RUN ln -s /work/src /src
USER 1000:1000
