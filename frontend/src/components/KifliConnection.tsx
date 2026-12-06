import { useEffect, useState } from "react";
import { api, loginUrl } from "../api/client";

export function KifliConnectPrompt() {
  return (
    <div role="status" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-gray-800">
      <p className="font-semibold">A Kifli nincs csatlakoztatva.</p>
      <p className="mt-1">
        Termékeket keresni csak akkor tudsz, ha csatlakozol a Kifli-fiókodhoz. A csatlakozás új lapon nyílik, utána gyere
        vissza ide, és keress újra.
      </p>
      <a
        href={loginUrl}
        target="_blank"
        rel="noreferrer"
        className="mt-3 inline-flex min-h-10 w-full items-center justify-center rounded-md bg-green-700 px-4 font-medium text-white hover:bg-green-800 sm:w-auto"
      >
        Csatlakozás a Kiflihez
      </a>
    </div>
  );
}

export function KifliConnection() {
  const [connected, setConnected] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.kifliStatus().then(
      (s) => {
        if (!cancelled) setConnected(s.connected);
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, []);

  if (connected === null) return null;
  return connected ? (
    <span role="status" className="rounded-full bg-green-100 px-3 py-1 text-sm font-medium text-green-800">
      Kifli csatlakoztatva
    </span>
  ) : (
    <KifliConnectPrompt />
  );
}
