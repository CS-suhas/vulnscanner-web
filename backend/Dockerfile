FROM python:3.12-slim

ARG TARGETARCH=amd64
ARG HELM_VERSION=v3.17.3

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

# Install skopeo, git, openssh-client, curl, and Helm CLI for container image, Git SSH, and Helm stack scanning
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl git openssh-client skopeo \
    && curl -fsSL "https://get.helm.sh/helm-${HELM_VERSION}-linux-${TARGETARCH}.tar.gz" \
       | tar -xz -C /tmp \
    && mv "/tmp/linux-${TARGETARCH}/helm" /usr/local/bin/helm \
    && rm -rf "/tmp/linux-${TARGETARCH}" /var/lib/apt/lists/* \
    && groupadd --gid 10001 appuser \
    && useradd --uid 10001 --gid 10001 --home-dir /tmp/vulnscanner --shell /usr/sbin/nologin appuser

WORKDIR /app

# Install local sibling vulnscanner library and plugins (provided via docker-compose additional_contexts)
COPY --from=vulnscanner / /deps/vulnscanner
COPY --from=vulnscanner_plugins / /deps/vulnscanner-plugins
RUN pip install /deps/vulnscanner /deps/vulnscanner-plugins

# Install FastAPI backend
COPY pyproject.toml ./
COPY src ./src
RUN pip install . \
    && mkdir -p /data/cache /tmp/vulnscanner \
    && chown -R 10001:10001 /data /tmp/vulnscanner

ENV HOME=/tmp/vulnscanner \
    XDG_CACHE_HOME=/data/cache \
    VULNSCANNER_DATA_DIR=/data \
    VULNSCANNER_TMP_DIR=/tmp/vulnscanner \
    FORWARDED_ALLOW_IPS=127.0.0.1

USER 10001:10001

EXPOSE 8000

CMD ["uvicorn", "vulnscanner_api.app:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
