# HirdUp code runner: Java 21 (Eclipse Temurin). Build context: backend/sandbox
# (scripts/build_sandbox_images.py). Harness is compiled into harness.jar here, and a
# class-data-sharing archive of the harness plus javac is recorded from a training
# run, so each run starts warm. Candidate files arrive per run in /src (a link
# into the /work tmpfs) and compile into /work; the root filesystem is read-only
# at run time.
FROM eclipse-temurin:21-jdk
# JVM flags that fit the 256 MB / 64 pid caps: serial GC, C1 only, capped heap,
# metaspace and code cache, no hsperfdata files (read-only root). They are not in
# JAVA_TOOL_OPTIONS, which prints "Picked up ..." on every start; the executor
# passes them explicitly.
ENV HOME=/work \
    HIRDUP_JAVA_FLAGS="-XX:+UseSerialGC -XX:TieredStopAtLevel=1 -Xms64m -Xmx128m -XX:MaxMetaspaceSize=96m -XX:ReservedCodeCacheSize=32m -XX:-UsePerfData -Xshare:auto -XX:SharedArchiveFile=/opt/hirdup/harness.jsa -Djava.io.tmpdir=/work"
COPY harness/Harness.java harness/Clock.java /opt/hirdup/
COPY images/java/cds/ /tmp/hirdup-cds/src/
# The harness ships as a jar: the archive refuses a non-empty directory on the
# classpath, and the run-time classpath must match the one recorded here.
RUN javac -d /tmp/hirdup-classes /opt/hirdup/Harness.java /opt/hirdup/Clock.java \
 && jar --create --file /opt/hirdup/harness.jar -C /tmp/hirdup-classes . \
 && rm -rf /opt/hirdup/Harness.java /opt/hirdup/Clock.java /tmp/hirdup-classes \
 && java $(echo "$HIRDUP_JAVA_FLAGS" | sed 's/-XX:SharedArchiveFile=[^ ]*//') \
        -XX:ArchiveClassesAtExit=/opt/hirdup/harness.jsa \
        -cp /opt/hirdup/harness.jar Harness /tmp/hirdup-cds/src /tmp/hirdup-cds/classes 60 60 \
 && test -s /opt/hirdup/harness.jsa \
 && rm -rf /tmp/hirdup-cds \
 && chmod -R a+rX /opt/hirdup
# /work must not exist in the image: the run-time tmpfs then mounts world-writable (1777).
RUN ln -s /work/src /src
USER 1000:1000
