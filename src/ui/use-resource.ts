"use client";

import { useCallback, useEffect, useState } from "react";
import { api, generalMessage } from "./api";

export type Resource<T> =
  | { status: "loading"; data: null; error: null }
  | { status: "error"; data: null; error: string }
  | { status: "ready"; data: T; error: null };

/** GET con estados de carga y error, y `setData` para reflejar lo que se guardó sin volver a pedir. */
export function useResource<T>(path: string | null) {
  const [resource, setResource] = useState<Resource<T>>({ status: "loading", data: null, error: null });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!path) return;
    let alive = true;
    api
      .get<T>(path)
      .then((data) => alive && setResource({ status: "ready", data, error: null }))
      .catch((error) => alive && setResource({ status: "error", data: null, error: generalMessage(error) }));
    return () => {
      alive = false;
    };
  }, [path, version]);

  const reload = useCallback(() => {
    setResource({ status: "loading", data: null, error: null });
    setVersion((v) => v + 1);
  }, []);

  const setData = useCallback((update: T | ((current: T) => T)) => {
    setResource((current) =>
      current.status === "ready"
        ? { status: "ready", data: typeof update === "function" ? (update as (c: T) => T)(current.data) : update, error: null }
        : current,
    );
  }, []);

  return { ...resource, reload, setData } as Resource<T> & { reload: () => void; setData: typeof setData };
}
