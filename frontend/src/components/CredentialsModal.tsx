import { useQueryClient } from '@tanstack/react-query';
import { Container, GitBranch, KeyRound, Layers, Loader2, Lock, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  getListCredentialsQueryKey,
  useCreateCredential,
  useDeleteCredential,
  useListCredentials,
} from '../api/generated/credentials/credentials';
import type { CredentialCreateRequestKind, CredentialSummaryResponse } from '../api/generated/model';
import { ApiError } from '../api/mutator';

interface CredentialsModalProps {
  open: boolean;
  isAdmin: boolean;
  onClose: () => void;
}

const KIND_META: Record<
  CredentialCreateRequestKind,
  { label: string; hostLabel: string; hostPlaceholder: string; secretLabel: string; secretPlaceholder: string }
> = {
  git_https: {
    label: 'Git (HTTPS / PAT)',
    hostLabel: 'Git Host',
    hostPlaceholder: 'github.com or gitlab.company.internal',
    secretLabel: 'Personal Access Token / Password',
    secretPlaceholder: 'ghp_... or glpat-...',
  },
  git_ssh: {
    label: 'Git (SSH Key)',
    hostLabel: 'Git Host',
    hostPlaceholder: 'github.com or git.company.internal',
    secretLabel: 'SSH Private Key (PEM)',
    secretPlaceholder: '-----BEGIN OPENSSH PRIVATE KEY-----\n...',
  },
  docker_registry: {
    label: 'Docker / OCI Registry',
    hostLabel: 'Registry Host',
    hostPlaceholder: 'ghcr.io or myorg.azurecr.io',
    secretLabel: 'Password / Registry Token',
    secretPlaceholder: 'Registry password or token',
  },
  helm_repo: {
    label: 'Helm Repository',
    hostLabel: 'Repository URL',
    hostPlaceholder: 'https://charts.company.internal',
    secretLabel: 'Password / Token',
    secretPlaceholder: 'Helm repository password or token',
  },
};

function KindIcon({ kind }: { kind: CredentialSummaryResponse['kind'] }) {
  if (kind === 'docker_registry') return <Container className="h-3.5 w-3.5 text-zinc-600" />;
  if (kind === 'helm_repo') return <Layers className="h-3.5 w-3.5 text-zinc-600" />;
  return <GitBranch className="h-3.5 w-3.5 text-zinc-600" />;
}

export function CredentialsModal({ open, isAdmin, onClose }: CredentialsModalProps) {
  const queryClient = useQueryClient();
  const credentialsQuery = useListCredentials({ query: { enabled: open } });
  const createMutation = useCreateCredential();
  const deleteMutation = useDeleteCredential();

  const [showAdd, setShowAdd] = useState(false);
  const [kind, setKind] = useState<CredentialCreateRequestKind>('docker_registry');
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [username, setUsername] = useState('');
  const [secret, setSecret] = useState('');
  const [repoName, setRepoName] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const items = credentialsQuery.data?.status === 200 ? credentialsQuery.data.data : [];
  const clusterCreds = items.filter((c) => c.source === 'cluster');
  const managedCreds = items.filter((c) => c.source === 'db');
  const meta = KIND_META[kind];

  const resetForm = () => {
    setName('');
    setHost('');
    setUsername('');
    setSecret('');
    setRepoName('');
    setError(null);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    createMutation.mutate(
      {
        data: {
          name: name.trim(),
          kind,
          host: host.trim(),
          username: kind === 'git_ssh' ? '' : username.trim(),
          secret,
          extra: kind === 'helm_repo' && repoName.trim() ? { repo_name: repoName.trim() } : {},
        },
      },
      {
        onSuccess: () => {
          void queryClient.invalidateQueries({ queryKey: getListCredentialsQueryKey() });
          resetForm();
          setShowAdd(false);
        },
        onError: (err) => {
          setError(err instanceof ApiError ? err.message : 'Failed to save credential.');
        },
      },
    );
  };

  const handleDelete = (credId: string) => {
    deleteMutation.mutate(
      { credId },
      {
        onSuccess: () => {
          void queryClient.invalidateQueries({ queryKey: getListCredentialsQueryKey() });
        },
      },
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/40 p-4 backdrop-blur-[1px]">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-zinc-900" />
            <h2 className="text-sm font-semibold text-zinc-900">Registry, Git &amp; Helm Credentials</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <p className="text-xs leading-relaxed text-zinc-600">
            Credentials are never returned after saving. UI-managed secrets are encrypted at rest in SQLite and
            materialized atomically into RAM-backed runtime config for Git, Docker/OCI, and Helm scans.
          </p>

          {credentialsQuery.isLoading ? (
            <div className="flex items-center gap-2 py-6 text-xs text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading credentials...
            </div>
          ) : null}

          {/* Cluster-mounted Kubernetes Secrets */}
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
              Cluster Secrets (Kubernetes)
            </div>
            {clusterCreds.length === 0 ? (
              <div className="rounded-md border border-dashed border-zinc-200 px-3 py-3 text-xs text-zinc-400">
                No cluster-mounted credentials detected.
              </div>
            ) : (
              <div className="divide-y divide-zinc-100 rounded-md border border-zinc-200">
                {clusterCreds.map((cred) => (
                  <div key={cred.id} className="flex items-center justify-between px-3 py-2.5 text-xs">
                    <div className="flex items-center gap-2.5">
                      <KindIcon kind={cred.kind} />
                      <div>
                        <div className="font-medium text-zinc-900">{cred.name}</div>
                        <div className="font-mono text-[11px] text-zinc-500">
                          {cred.host}
                          {cred.username ? ` · ${cred.username}` : ''}
                        </div>
                      </div>
                    </div>
                    <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                      Read-only Secret
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Database-managed encrypted credentials */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                <Lock className="h-3.5 w-3.5 text-zinc-600" />
                Managed Credentials (Encrypted)
              </div>
              {isAdmin && !showAdd ? (
                <button
                  type="button"
                  onClick={() => setShowAdd(true)}
                  className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-zinc-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Credential
                </button>
              ) : null}
            </div>

            {showAdd && isAdmin ? (
              <form onSubmit={handleSubmit} className="mb-4 space-y-3 rounded-md border border-zinc-200 bg-zinc-50 p-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-700">Type</label>
                    <select
                      value={kind}
                      onChange={(e) => setKind(e.target.value as CredentialCreateRequestKind)}
                      className="w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900"
                    >
                      {Object.entries(KIND_META).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-700">Display Name</label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Company Harbor Registry"
                      className="w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-700">{meta.hostLabel}</label>
                    <input
                      type="text"
                      required
                      value={host}
                      onChange={(e) => setHost(e.target.value)}
                      placeholder={meta.hostPlaceholder}
                      className="w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900"
                    />
                  </div>
                  {kind !== 'git_ssh' ? (
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-zinc-700">Username</label>
                      <input
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder={kind === 'git_https' ? 'x-access-token' : 'ci-bot'}
                        className="w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900"
                      />
                    </div>
                  ) : null}
                </div>

                {kind === 'helm_repo' ? (
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-700">
                      Helm Repo Alias (optional)
                    </label>
                    <input
                      type="text"
                      value={repoName}
                      onChange={(e) => setRepoName(e.target.value)}
                      placeholder="company-charts"
                      className="w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900"
                    />
                  </div>
                ) : null}

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-700">{meta.secretLabel}</label>
                  {kind === 'git_ssh' ? (
                    <textarea
                      required
                      rows={4}
                      value={secret}
                      onChange={(e) => setSecret(e.target.value)}
                      placeholder={meta.secretPlaceholder}
                      className="w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900"
                    />
                  ) : (
                    <input
                      type="password"
                      required
                      value={secret}
                      onChange={(e) => setSecret(e.target.value)}
                      placeholder={meta.secretPlaceholder}
                      className="w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900"
                    />
                  )}
                </div>

                {error ? <div className="text-xs text-red-600">{error}</div> : null}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      resetForm();
                      setShowAdd(false);
                    }}
                    className="rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={createMutation.isPending}
                    className="inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
                  >
                    {createMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    Save Encrypted
                  </button>
                </div>
              </form>
            ) : null}

            {managedCreds.length === 0 ? (
              <div className="rounded-md border border-dashed border-zinc-200 px-3 py-3 text-xs text-zinc-400">
                No UI-managed credentials saved yet.
                {!isAdmin ? ' Contact an administrator to add credentials.' : ''}
              </div>
            ) : (
              <div className="divide-y divide-zinc-100 rounded-md border border-zinc-200">
                {managedCreds.map((cred) => (
                  <div key={cred.id} className="flex items-center justify-between px-3 py-2.5 text-xs">
                    <div className="flex items-center gap-2.5">
                      <KindIcon kind={cred.kind} />
                      <div>
                        <div className="font-medium text-zinc-900">{cred.name}</div>
                        <div className="font-mono text-[11px] text-zinc-500">
                          {KIND_META[cred.kind]?.label ?? cred.kind} · {cred.host}
                          {cred.username ? ` · ${cred.username}` : ''}
                        </div>
                      </div>
                    </div>
                    {isAdmin ? (
                      <button
                        type="button"
                        onClick={() => handleDelete(cred.id)}
                        disabled={deleteMutation.isPending}
                        title="Delete credential"
                        className="rounded p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
