import { useEffect } from "react";
import { loginUrl } from "../api/client";
import { useKifliStatus } from "../lib/useKifliStatus";

const SEARCH_TEXT =
  "Termékeket keresni csak akkor tudsz, ha csatlakozol a Kifli-fiókodhoz. A csatlakozás új lapon nyílik, utána gyere vissza ide, és keress újra.";

export function KifliConnectPrompt({ text = SEARCH_TEXT }: { text?: string } = {}) {
  return (
    <div role="status" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-gray-800">
      <p className="font-semibold">A Kifli nincs csatlakoztatva.</p>
      <p className="mt-1">{text}</p>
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

// assumeDisconnected: the caller already knows (a 409), so the prompt shows at once; focus still re-checks.
export function KifliConnection({
  assumeDisconnected = false,
  promptText,
}: { assumeDisconnected?: boolean; promptText?: string } = {}) {
  const { connected, report } = useKifliStatus();
  useEffect(() => {
    if (assumeDisconnected) report(false);
  }, [assumeDisconnected, report]);

  if (connected === null) return null;
  return connected ? (
    <span role="status" className="rounded-full bg-green-100 px-3 py-1 text-sm font-medium text-green-800">
      Kifli csatlakoztatva
    </span>
  ) : (
    <KifliConnectPrompt text={promptText} />
  );
}
