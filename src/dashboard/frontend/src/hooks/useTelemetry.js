import { useState, useEffect, useCallback } from 'react';

export function useTelemetry(intervalMs = 250) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [lastFetchAt, setLastFetchAt] = useState(null);
  const [isStale, setIsStale] = useState(false);
  const [paused, setPaused] = useState(false);

  const togglePaused = useCallback(() => setPaused((p) => !p), []);

  useEffect(() => {
    if (paused) return;

    let isMounted = true;
    let timeoutId = null;
    const controller = new AbortController();

    const fetchTelemetry = async () => {
      try {
        const response = await fetch('/api/telemetry', { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const json = await response.json();
        if (!isMounted) return;
        if (json.error) {
          setError(json.error);
        } else {
          const now = Date.now();
          setData(json);
          setError(null);
          setLastFetchAt(now);
          setIsStale(
            Boolean(
              json.last_update &&
              now - new Date(json.last_update).getTime() > 15000
            )
          );
        }
      } catch (err) {
        if (err.name !== 'AbortError' && isMounted) {
          setError(err.message);
        }
      } finally {
        if (isMounted) {
          timeoutId = setTimeout(fetchTelemetry, intervalMs);
        }
      }
    };

    fetchTelemetry();

    return () => {
      isMounted = false;
      controller.abort();
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [intervalMs, paused]);

  return { data, error, lastFetchAt, paused, togglePaused, isStale };
}
