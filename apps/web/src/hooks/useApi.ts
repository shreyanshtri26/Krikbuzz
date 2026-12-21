import { useCallback } from 'react';

export class ApiError extends Error {
  status: number;
  code: string;
  retryAfter?: number;

  constructor(status: number, code: string, message: string, retryAfter?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

export function useApi(token: string | null) {
  const request = useCallback(
    async <T>(path: string, init: RequestInit = {}, retried = false): Promise<T> => {
      const headers = new Headers(init.headers);
      if (token) headers.set('Authorization', `Bearer ${token}`);
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }

      const url = path.startsWith('http') ? path : `${API_BASE}${path}`;
      const method = (init.method ?? 'GET').toUpperCase();

      let res: Response;
      try {
        res = await fetch(url, { ...init, headers });
      } catch {
        // Retry GET requests once on transient network errors (ARCHITECTURE.md §3.2)
        if (method === 'GET' && !retried) {
          return request<T>(path, init, true);
        }
        throw new ApiError(0, 'network_error', 'Network error — please check your connection.');
      }

      const contentType = res.headers.get('content-type') ?? '';
      const data = contentType.includes('application/json') ? await res.json() : null;

      if (!res.ok) {
        const message =
          data?.reason ?? data?.message ?? data?.error ?? `Request failed (${res.status})`;
        const code = data?.error ?? 'http_error';
        const retryAfter = Number(res.headers.get('retry-after') ?? data?.retryAfter ?? 0) || undefined;
        throw new ApiError(res.status, code, message, retryAfter);
      }

      return data as T;
    },
    [token],
  );

  return { request };
}
