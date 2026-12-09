const API_BASE_URL = '/api';

/**
 * Sends a request to the DBVerse backend.
 * GET is used for retrieval and POST for operations
 * that provide a request body.
 */
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const options: RequestInit =
    body === undefined
      ? { method: 'GET' }
      : {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        };

  const response = await fetch(`${API_BASE_URL}${path}`, options);

  const data = await response.json().catch(() => ({
    error: 'API unavailable. Start the backend and PostgreSQL.',
  }));

  if (!response.ok) {
    throw new Error(data.error ?? 'Request failed');
  }

  return data as T;
}
