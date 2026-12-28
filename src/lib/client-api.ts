/** Error of a refused request, with the message the server wants the user to see. */
export class RequestError extends Error {
  constructor(
    message: string,
    public readonly data: Record<string, unknown> = {}
  ) {
    super(message);
  }
}

async function request<T>(url: string, init: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new RequestError("Không kết nối được máy chủ. Vui lòng kiểm tra mạng và thử lại.");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new RequestError(json.error || `Máy chủ từ chối yêu cầu (${res.status}).`, json);
  }
  return json as T;
}

export function getJson<T>(url: string): Promise<T> {
  return request<T>(url, { cache: "no-store" });
}

export function sendJson<T = Record<string, unknown>>(
  method: "POST" | "PATCH" | "DELETE",
  url: string,
  body?: unknown
): Promise<T> {
  return request<T>(url, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Có lỗi xảy ra. Vui lòng thử lại.";
}

/** Today in Vietnam (YYYY-MM-DD), whatever the time zone of the browser. */
export function todayVn(): string {
  return new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
}
