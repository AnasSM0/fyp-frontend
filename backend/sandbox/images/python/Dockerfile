# HirdUp code runner: Python 3.12. Candidate files arrive per run in /src
# (a link into the /work tmpfs); the root filesystem is read-only at run time.
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOME=/work
# /work must not exist in the image: the run-time tmpfs then mounts world-writable (1777).
RUN ln -s /work/src /src
USER 1000:1000
