import type { KifliProduct } from "../../api/types";
import { formatHuf } from "../../lib/format";
import { kifliProductUrl } from "../../lib/kifli";

export function ProductCard({ product, onClear }: { product: KifliProduct; onClear?: () => void }) {
  return (
    <div className="flex gap-3 rounded-lg border border-green-200 bg-green-50 p-3">
      {product.image_url && (
        <img src={product.image_url} alt={product.name} className="size-14 shrink-0 rounded bg-white object-contain" />
      )}
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-gray-900">{product.name}</p>
        <p className="text-gray-600">
          {formatHuf(product.price)}
          {product.textual_amount && ` · ${product.textual_amount}`}
          {!product.in_stock && <span className="text-amber-700"> · jelenleg nem kapható</span>}
        </p>
        {product.description && <p className="mt-1 line-clamp-2 text-gray-500">{product.description}</p>}
        <a
          href={kifliProductUrl(product.product_id)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-10 items-center font-medium text-green-700 underline"
        >
          Megnézem a Kiflin
        </a>
      </div>
      {onClear && (
        <button type="button" onClick={onClear} className="inline-flex min-h-10 items-center self-start text-sm text-gray-600 underline">
          Másik termék
        </button>
      )}
    </div>
  );
}
