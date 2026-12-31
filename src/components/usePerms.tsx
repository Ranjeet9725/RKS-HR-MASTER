"use client";
import { useEffect, useMemo, useState } from "react";

export type Me = { id: string; name: string; role: string; perms: string[]; staffId: string | null; company: { id: string; name: string; weeklyOff: number } };
let cache: Promise<Me> | null = null;

export function useMe() {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    cache ??= fetch("/api/auth/me").then((r) => r.json());
    cache.then(setMe).catch(() => (cache = null));
  }, []);
  return me;
}

export function usePerms() {
  const me = useMe();
  return useMemo(() => new Set(me?.perms ?? []), [me]);
}
