"use client";

import * as React from "react";
import { errorText, getJson } from "@/lib/client-api";

/** Loads one GET endpoint. The old data stays on screen while it reloads. */
export function useApiData<T>(url: string) {
  const [data, setData] = React.useState<T | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const latest = React.useRef(0);

  const reload = React.useCallback(async () => {
    const turn = ++latest.current;
    setLoading(true);
    try {
      const json = await getJson<T>(url);
      // A slower answer to an earlier filter must not replace the current one.
      if (turn !== latest.current) return;
      setData(json);
      setError(null);
    } catch (e) {
      if (turn === latest.current) setError(errorText(e));
    } finally {
      if (turn === latest.current) setLoading(false);
    }
  }, [url]);

  React.useEffect(() => {
    reload();
  }, [reload]);

  return { data, loading: loading && !data, error, reload };
}
