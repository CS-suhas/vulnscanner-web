export interface ApiFieldError {
  field: string;
  message: string;
}

export class ApiError extends Error {
  status: number;
  hint?: string;
  fieldErrors: ApiFieldError[];

  constructor(status: number, message: string, hint?: string, fieldErrors: ApiFieldError[] = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.hint = hint;
    this.fieldErrors = fieldErrors;
  }
}

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';

type TokenProvider = () => string | null;
let tokenProvider: TokenProvider = () => null;

export function setAuthTokenProvider(provider: TokenProvider): void {
  tokenProvider = provider;
}

export function getAuthToken(): string | null {
  return tokenProvider();
}

export const apiFetch = async <T>(url: string, options?: RequestInit): Promise<T> => {
  const token = tokenProvider();
  const response = await fetch(`${API_BASE}${url}`, {
    ...options,
    headers: {
      ...(options?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options?.headers,
    },
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    let hint: string | undefined;
    let fieldErrors: ApiFieldError[] = [];

    try {
      const data = await response.json();
      if (typeof data?.detail === 'string') {
        message = data.detail;
      } else if (Array.isArray(data?.detail)) {
        message = data.detail.map((d: { msg?: string }) => d.msg).filter(Boolean).join('; ') || message;
      }
      if (typeof data?.hint === 'string') {
        hint = data.hint;
      }
      if (Array.isArray(data?.field_errors)) {
        fieldErrors = data.field_errors;
      }
    } catch {
      // Fallback to status text
    }

    throw new ApiError(response.status, message, hint, fieldErrors);
  }

  let data: unknown = undefined;
  if (response.status !== 204) {
    const contentType = response.headers.get('content-type') ?? '';
    data = contentType.includes('application/json') ? await response.json() : await response.text();
  }

  return {
    data,
    status: response.status,
    headers: response.headers,
  } as T;
};

export function reportDownloadUrl(scanId: string, format: string): string {
  return `${API_BASE}/api/scans/${encodeURIComponent(scanId)}/report/${encodeURIComponent(format)}`;
}

export function planDownloadUrl(scanId: string, format: string): string {
  return `${API_BASE}/api/scans/${encodeURIComponent(scanId)}/plan/download/${encodeURIComponent(format)}`;
}

export function scanEventsUrl(scanId: string): string {
  const base = `${API_BASE}/api/scans/${encodeURIComponent(scanId)}/events`;
  const token = tokenProvider();
  return token ? `${base}?access_token=${encodeURIComponent(token)}` : base;
}

export async function downloadAuthenticatedFile(url: string, fallbackFilename: string): Promise<void> {
  const token = tokenProvider();
  const response = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!response.ok) {
    throw new ApiError(response.status, `Download failed (${response.status})`);
  }
  const disposition = response.headers.get('content-disposition') ?? '';
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const filename = match?.[1] ?? fallbackFilename;
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
