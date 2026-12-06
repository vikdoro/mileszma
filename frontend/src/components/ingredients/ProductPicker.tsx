import { useEffect, useRef, useState } from "react";
import { api, errorMessage, isKifliNotConnected } from "../../api/client";
import type { KifliProduct } from "../../api/types";
import { formatHuf } from "../../lib/format";
import { packLabel } from "../../lib/kifli";
import { useKifliStatus } from "../../lib/useKifliStatus";
import { KifliConnectPrompt } from "../KifliConnection";

export function ProductPicker({
  label,
  onPick,
  onCancel,
  autoFocus,
}: {
  label: string;
  onPick: (p: KifliProduct) => void;
  onCancel?: () => void;
  autoFocus?: boolean;
}) {
  const { connected, report } = useKifliStatus();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<KifliProduct[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus) boxRef.current?.focus();
    // Only on mount.
  }, []);

  async function search() {
    if (!query.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const found = await api.searchKifli(query.trim());
      setResults(found);
      report(true);
    } catch (e) {
      if (isKifliNotConnected(e)) {
        report(false);
        setResults(null);
      } else {
        setError(errorMessage(e));
      }
    } finally {
      setBusy(false);
    }
  }

  async function pick(p: KifliProduct) {
    setBusy(true);
    setError(null);
    try {
      const details = await api.getKifliProduct(p.product_id);
      report(true);
      onPick({ ...details, image_url: p.image_url ?? details.image_url });
    } catch (e) {
      if (isKifliNotConnected(e)) report(false);
      else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      {connected === false && !busy && <KifliConnectPrompt />}
      <div className="flex gap-2">
        <input
          ref={boxRef}
          type="search"
          aria-label={`Kifli keresés: ${label}`}
          placeholder="Keresés a Kiflin, pl. joghurt"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void search();
            }
          }}
          className="min-h-10 min-w-0 flex-1 rounded-md border border-gray-300 px-2.5 text-base"
        />
        <button
          type="button"
          onClick={() => void search()}
          disabled={busy}
          className="min-h-10 rounded-md border border-gray-300 px-3 text-sm hover:bg-gray-50 disabled:opacity-50"
        >
          Keresés
        </button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {results?.length === 0 && <p className="text-sm text-gray-500">Nincs találat.</p>}
      {results && results.length > 0 && (
        <ul className="divide-y divide-gray-100 rounded-md border border-gray-200 bg-white">
          {results.map((p) => {
            const pack = packLabel(p);
            return (
              <li key={p.product_id}>
                <button
                  type="button"
                  onClick={() => void pick(p)}
                  disabled={busy}
                  className="flex min-h-10 w-full items-center gap-3 px-3 py-2 text-left hover:bg-gray-50 disabled:opacity-50"
                >
                  {p.image_url ? (
                    <img src={p.image_url} alt="" className="size-10 shrink-0 rounded bg-white object-contain" />
                  ) : (
                    <span aria-hidden="true" className="size-10 shrink-0 rounded bg-gray-100" />
                  )}
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="block font-medium text-gray-900">{p.name}</span>
                    <span className="block text-gray-500">
                      <span>{formatHuf(p.price)}</span>
                      {pack && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span>{pack}</span>
                        </>
                      )}
                    </span>
                    {!p.in_stock && <span className="block text-xs font-medium text-amber-700">Jelenleg nem kapható</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          aria-label={`Mégse: ${label}`}
          className="min-h-10 rounded-md border border-gray-300 px-3 text-sm text-gray-700 hover:bg-gray-50"
        >
          Mégse
        </button>
      )}
    </div>
  );
}
