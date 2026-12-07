// The shopping page's sticky bottom bar: total, cart feedback and the button that fills the Kifli cart.
// Spec: docs/milestones/03-kifli-order/09-add-to-cart-and-checkout-link.md
import { formatHuf } from "../lib/format";
import { KifliConnection } from "./KifliConnection";

export type CartFeedback = "none" | "notConnected" | "nothing" | "failed";

export const CART_CONNECT_TEXT =
  "A termékeket csak akkor tudjuk a kosaradba tenni, ha csatlakozol a Kifli-fiókodhoz. A csatlakozás új lapon nyílik, utána gyere vissza ide, és nyomd meg újra a gombot.";

const smallButton = "min-h-10 rounded-full border border-gray-300 bg-white px-3.5 text-sm font-medium text-green-700 hover:bg-gray-50";

interface CartBarProps {
  total: number;
  busy: boolean;
  allZero: boolean;
  feedback: CartFeedback;
  onAddToCart: () => void;
  onReload: () => void;
}

export function CartBar({ total, busy, allZero, feedback, onAddToCart, onReload }: CartBarProps) {
  return (
    <section
      aria-label="Kosár"
      className="sticky bottom-0 z-10 -mx-4 space-y-2 border-t border-gray-200 bg-white/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:-mx-6 sm:px-6"
    >
      {feedback === "notConnected" && <KifliConnection assumeDisconnected promptText={CART_CONNECT_TEXT} />}
      {feedback === "nothing" && (
        <div role="status" className="space-y-2 text-sm text-gray-700">
          <p>Nincs mit a kosárba tenni: ezeket a napokat közben már megrendelted, vagy nincs bennük rendelnivaló. Töltsd újra a bevásárlást.</p>
          <button type="button" onClick={onReload} className={smallButton}>
            Újratöltöm
          </button>
        </div>
      )}
      {feedback === "failed" && (
        <p role="alert" className="text-sm text-red-600">
          Nem sikerült a kosárba tenni. Semmi nem lett megrendeltként megjelölve, nyugodtan próbáld újra.
        </p>
      )}
      {allZero && <p className="text-sm text-gray-600">Minden tételnél 0 csomag van, így nincs mit a kosárba tenni.</p>}
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col">
          <span className="text-sm text-gray-600">Összesen</span>
          <span className="text-lg font-semibold text-gray-900">{formatHuf(total)}</span>
        </div>
        <button
          type="button"
          onClick={onAddToCart}
          disabled={busy || allZero}
          className="min-h-11 rounded-full bg-green-700 px-5 font-medium text-white hover:bg-green-800 disabled:opacity-50"
        >
          {busy ? "Kosárba rakom…" : "Berakom a Kifli-kosárba"}
        </button>
      </div>
    </section>
  );
}
