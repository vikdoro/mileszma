import type { KifliProduct } from "../../api/types";
import { formatHuf } from "../../lib/format";
import { kifliProductUrl, packLabel } from "../../lib/kifli";

const ACTION = "inline-flex min-h-10 items-center rounded-md border border-gray-300 bg-white px-3 text-sm text-gray-700 hover:bg-gray-50";

export function ProductCard({
  product,
  label,
  onChange,
  onRemove,
}: {
  product: KifliProduct;
  label: string;
  onChange?: () => void;
  onRemove?: () => void;
}) {
  const pack = packLabel(product);
  return (
    <div role="group" aria-label={`Kifli termék: ${label}`} className="rounded-lg border border-green-200 bg-green-50 p-3">
      <div className="flex gap-3">
        {product.image_url ? (
          <img src={product.image_url} alt="" className="size-14 shrink-0 rounded bg-white object-contain" />
        ) : (
          <span aria-hidden="true" className="size-14 shrink-0 rounded bg-white" />
        )}
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium text-gray-900">{product.name}</p>
          <p className="text-gray-600">
            <span>{formatHuf(product.price)}</span>
            {pack && (
              <>
                <span aria-hidden="true"> · </span>
                <span>{pack}</span>
              </>
            )}
          </p>
          {!product.in_stock && (
            <p>
              <span className="inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
                Jelenleg nem kapható
              </span>
            </p>
          )}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <a
          href={kifliProductUrl(product.product_id)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-10 items-center px-1 text-sm font-medium text-green-700 underline"
        >
          Megnézem a Kiflin
        </a>
        {onChange && (
          <button type="button" data-product-action="change" onClick={onChange} className={ACTION}>
            Másik termék
          </button>
        )}
        {onRemove && (
          <button type="button" onClick={onRemove} className={ACTION}>
            Termék eltávolítása
          </button>
        )}
      </div>
    </div>
  );
}
