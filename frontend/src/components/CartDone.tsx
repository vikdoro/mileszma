// What went into the Kifli cart, with the checkout link (replaces the review after a successful cart request).
// Spec: docs/milestones/03-kifli-order/09-add-to-cart-and-checkout-link.md
import type { RangeCartResult } from "../api/types";

export function CartDone({ result }: { result: RangeCartResult }) {
  const names = new Map(result.plan.lines.map((l) => [l.product_id, l.name]));
  return (
    <section aria-labelledby="cart-done-heading" className="space-y-3 rounded-lg border border-green-200 bg-green-50 p-4">
      <h2 id="cart-done-heading" className="text-lg font-semibold text-gray-900">
        Bekerült a Kifli-kosaradba
      </h2>
      <ul aria-label="Bekerült a Kifli-kosaradba" className="space-y-1 text-sm text-gray-900">
        {result.added.map((item) => (
          <li key={item.product_id}>{`${names.get(item.product_id) ?? `Kifli termék ${item.product_id}`}: ${item.packs} csomag`}</li>
        ))}
      </ul>
      {result.marked_ordered.length > 0 && (
        <p className="text-sm text-gray-700">
          {`${result.marked_ordered.length} étel megjelölve megrendeltként, a következő bevásárlásból kimarad.`}
        </p>
      )}
      {result.checkout_url !== null ? (
        <a
          href={result.checkout_url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center rounded-full bg-green-700 px-5 font-medium text-white hover:bg-green-800"
        >
          Tovább a pénztárhoz
        </a>
      ) : (
        <p className="text-sm text-gray-700">
          A termékek a kosaradban vannak, de a pénztár linkjét nem sikerült lekérni. Nyisd meg a Kiflit, és ott fejezd be a rendelést.
        </p>
      )}
    </section>
  );
}
