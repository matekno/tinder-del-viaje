"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

const MEMBER_KEY = "viaje:member";
const ADMIN_KEY = "viaje:admin";

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener("viaje:member", callback);
  window.addEventListener("viaje:admin", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("viaje:member", callback);
    window.removeEventListener("viaje:admin", callback);
  };
}

// undefined = todavía no sabemos (render del servidor), null = no eligió
export function useMember(): string | null | undefined {
  return useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(MEMBER_KEY),
    () => undefined,
  );
}

export function setMember(name: string | null) {
  if (name) {
    localStorage.setItem(MEMBER_KEY, name);
    document.cookie = `member=${encodeURIComponent(name)}; path=/; max-age=31536000; samesite=lax`;
  } else {
    localStorage.removeItem(MEMBER_KEY);
    document.cookie = "member=; path=/; max-age=0";
  }
  window.dispatchEvent(new Event("viaje:member"));
}

// Cartas que agregué desde este celu: id -> código para poder editarlas. El servidor no sabe de quién son.
const MY_CARDS_KEY = "viaje:mis-cartas";

export function getMyCardTokens(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(MY_CARDS_KEY) || "{}");
  } catch {
    return {};
  }
}

export function setMyCardToken(id: string, token: string | null) {
  const all = getMyCardTokens();
  if (token) all[id] = token;
  else delete all[id];
  localStorage.setItem(MY_CARDS_KEY, JSON.stringify(all));
}

export function getAdminKey() {
  return localStorage.getItem(ADMIN_KEY);
}

export function setAdminKey(key: string | null) {
  if (key) localStorage.setItem(ADMIN_KEY, key);
  else localStorage.removeItem(ADMIN_KEY);
  window.dispatchEvent(new Event("viaje:admin"));
}

// Si este navegador tiene guardada la clave de admin.
export function useIsAdmin(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => !!localStorage.getItem(ADMIN_KEY),
    () => false,
  );
}

export async function getJSON<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.error || "Error"), { status: res.status });
  return data as T;
}

export async function sendJSON<T>(url: string, method: string, payload: unknown, admin = false): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (admin) headers["x-admin-key"] = getAdminKey() || "";
  const res = await fetch(url, { method, headers, body: JSON.stringify(payload) });
  const data = await res.json().catch(() => ({}));
  // data: lo que mandó el servidor con el error (por ejemplo, cómo quedó algo que otro editó).
  if (!res.ok) throw Object.assign(new Error(data.error || "Error"), { status: res.status, data });
  return data as T;
}

// Pide la clave de admin la primera vez y la guarda.
export async function ensureAdmin(): Promise<boolean> {
  let key = getAdminKey();
  // Si el servidor no tiene clave, se entra directo sin preguntar nada.
  const probe = await fetch("/api/admin/check", { method: "POST", headers: { "x-admin-key": key || "" } }).catch(() => null);
  if (probe?.ok) {
    setAdminKey(key || "sin-clave");
    return true;
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    if (!key) key = window.prompt("Clave de admin") || "";
    if (!key) return false;
    const res = await fetch("/api/admin/check", { method: "POST", headers: { "x-admin-key": key } });
    if (res.ok) {
      setAdminKey(key);
      return true;
    }
    const data = await res.json().catch(() => ({}));
    alert(data.error || "Clave incorrecta");
    setAdminKey(null);
    key = null;
  }
  return false;
}

export function usePolling<T>(url: string | null, ms: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<(Error & { status?: number }) | null>(null);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    const tick = () =>
      getJSON<T>(url)
        .then((d) => {
          if (!alive) return;
          setData(d);
          setError(null);
        })
        .catch((e) => alive && setError(e));
    tick();
    const id = ms > 0 ? setInterval(tick, ms) : null;
    return () => {
      alive = false;
      if (id) clearInterval(id);
    };
  }, [url, ms]);
  return { data, error, setData };
}

// ¿La pantalla es de computadora? (ancho de sobra para la agenda del editor). En el servidor, no.
export function useWide(query = "(min-width: 1024px)") {
  return useSyncExternalStore(
    (callback) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", callback);
      return () => mq.removeEventListener("change", callback);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
