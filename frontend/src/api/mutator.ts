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

export const apiFetch = async <T>(url: string, options?: RequestInit): Promise<T> => {
  const response = await fetch(`${API_BASE}${url}`, {
    ...options,
    headers: {
      ...(options?.body ? { 'Content-Type': 'application/json' } : {}),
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
  return `${API_BASE}/api/scans/${encodeURIComponent(scanId)}/events`;
}
