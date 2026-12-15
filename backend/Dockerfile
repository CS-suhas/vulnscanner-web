FROM python:3.12-slim

ARG TARGETARCH=amd64
ARG HELM_VERSION=v3.17.3

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

# Install skopeo, git, curl, and Helm CLI for container image and Helm stack scanning
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl git skopeo \
    && curl -fsSL "https://get.helm.sh/helm-${HELM_VERSION}-linux-${TARGETARCH}.tar.gz" \
       | tar -xz -C /tmp \
    && mv "/tmp/linux-${TARGETARCH}/helm" /usr/local/bin/helm \
    && rm -rf "/tmp/linux-${TARGETARCH}" /var/lib/apt/lists/*

WORKDIR /app

# Install local sibling vulnscanner library and plugins (provided via docker-compose additional_contexts)
COPY --from=vulnscanner / /deps/vulnscanner
COPY --from=vulnscanner_plugins / /deps/vulnscanner-plugins
RUN pip install /deps/vulnscanner /deps/vulnscanner-plugins

# Install FastAPI backend
COPY pyproject.toml ./
COPY src ./src
RUN pip install .

EXPOSE 8000

CMD ["uvicorn", "vulnscanner_api.app:app", "--host", "0.0.0.0", "--port", "8000"]
