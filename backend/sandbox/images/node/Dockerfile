# HirdUp code runner: Node 22 for JavaScript and TypeScript (types stripped by
# --experimental-strip-types). Candidate files arrive per run in /src (a link
# into the /work tmpfs); the root filesystem is read-only at run time.
FROM node:22-slim
ENV HOME=/work \
    NODE_ENV=production
# /work must not exist in the image: the run-time tmpfs then mounts world-writable (1777).
RUN ln -s /work/src /src
USER 1000:1000
