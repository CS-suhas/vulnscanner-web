# Kubernetes Production Deployment Guide

This guide covers deploying `vulnscanner-web` to a company Kubernetes cluster with:

- **SQLite (WAL mode) + ReadWriteOnce PVC** for persistent scan history, pre-rendered reports, fix plans, saved scans, and encrypted credentials (`replicas: 1`, `strategy: Recreate`).
- **Keycloak OIDC** authentication (Frontend Authorization Code + PKCE; Backend JWKS JWT validation + role-based access control).
- **Hybrid credentials management**: cluster-mounted Kubernetes Secrets for default Git / Docker / Helm access plus Fernet-encrypted UI-managed credentials materialized atomically into RAM-backed `emptyDir`.
- **Hardened non-root containers** with `readOnlyRootFilesystem: true`, `allowPrivilegeEscalation: false`, and `VULNSCANNER_DISABLE_LOCAL_FS=true`.

---

## 1. Configure Keycloak Client

Create a **Public** OpenID Connect client in your Keycloak realm (for example `platform`):

- **Client ID**: `vulnscanner-web`
- **Client authentication**: Off (Public client using PKCE)
- **Standard flow**: Enabled
- **Valid redirect URIs**: `https://vulnscanner.company.internal/auth/callback`
- **Valid post logout redirect URIs**: `https://vulnscanner.company.internal/*`
- **Web origins**: `https://vulnscanner.company.internal`
- **Realm role (optional admin RBAC)**: Create a realm role named `vulnscanner-admin` and assign it to users who should be allowed to add or delete UI-managed credentials.
- **Audience mapper (recommended)**: Add a Client Scope / Audience mapper so `aud` includes `vulnscanner-web` (or set `oidc.audience` in `values.yaml` to match your realm's access token `aud` claim).

---

## 2. Create Secrets (Master Key & Optional Cluster Credentials)

Generate a Fernet master key for encrypting UI-managed credentials stored in SQLite:

```bash
MASTER_KEY=$(python3 -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())")

kubectl create namespace vulnscanner

kubectl -n vulnscanner create secret generic vulnscanner-master-key \
  --from-literal=master-key="${MASTER_KEY}"
```

> **Production tip:** Manage `vulnscanner-master-key` (and the optional cluster secrets below) with External Secrets Operator, HashiCorp Vault, or SealedSecrets so the key is never committed to Git. Back up this key alongside your PVC — losing it makes previously stored DB credentials unreadable.

### Optional Cluster-Mounted Default Credentials

You can mount pre-existing Kubernetes Secrets as read-only defaults (visible in the UI under **Credentials → Cluster Secrets**):

```bash
# Docker / OCI registry pull credentials
kubectl -n vulnscanner create secret docker-registry vulnscanner-docker-auth \
  --docker-server=registry.company.internal \
  --docker-username=ci-reader \
  --docker-password='...'

# Git HTTPS credentials (git-credential-store format)
kubectl -n vulnscanner create secret generic vulnscanner-git-creds \
  --from-literal=credentials='https://oauth2:TOKEN@gitlab.company.internal'

# Git SSH key
kubectl -n vulnscanner create secret generic vulnscanner-git-ssh \
  --from-file=id_ed25519=./ci_deploy_key

# Helm repositories.yaml
kubectl -n vulnscanner create secret generic vulnscanner-helm-repos \
  --from-file=repositories.yaml=./repositories.yaml
```

---

## 3. Deploy with Helm

Create a `values-prod.yaml`:

```yaml
backend:
  image:
    repository: registry.company.internal/security/vulnscanner-web-backend
    tag: "0.2.0"

frontend:
  image:
    repository: registry.company.internal/security/vulnscanner-web-frontend
    tag: "0.2.0"

masterKey:
  existingSecret: vulnscanner-master-key

oidc:
  enabled: true
  issuerUrl: "https://keycloak.company.internal/realms/platform"
  clientId: "vulnscanner-web"
  adminRole: "vulnscanner-admin"

clusterSecrets:
  dockerConfigSecretName: vulnscanner-docker-auth
  gitCredentialsSecretName: vulnscanner-git-creds
  gitSshSecretName: vulnscanner-git-ssh
  helmRepositoriesSecretName: vulnscanner-helm-repos

persistence:
  enabled: true
  storageClassName: standard-rwo
  size: 10Gi

ingress:
  enabled: true
  className: nginx
  hosts:
    - host: vulnscanner.company.internal
      paths:
        - path: /
          pathType: Prefix
  tls:
    - secretName: vulnscanner-tls
      hosts:
        - vulnscanner.company.internal
```

Install or upgrade the release:

```bash
helm upgrade --install vulnscanner deploy/helm/vulnscanner-web \
  --namespace vulnscanner \
  --create-namespace \
  -f values-prod.yaml
```

---

## 4. Operational Notes

- **Single-writer SQLite**: The backend Deployment is pinned to `replicas: 1` with `strategy: Recreate` so the old pod detaches the `ReadWriteOnce` PVC before the new pod mounts it. Any scans that were in flight during a restart are automatically marked `failed` with a clear message on startup.
- **SSE & Ingress timeouts**: The Ingress template configures `proxy-read-timeout: "3600"` and `proxy-buffering: "off"` so live scan progress streams (`/api/scans/{id}/events`) do not time out or buffer.
- **Backups**: Use your cluster's VolumeSnapshot / Velero schedule on the `vulnscanner-data` PVC, or run `sqlite3 /data/vulnscanner.db ".backup '/data/backup.db'"` via a CronJob.
- **Health probes**: Liveness uses `/api/health`; readiness uses `/api/ready` (verifies SQLite connectivity).
