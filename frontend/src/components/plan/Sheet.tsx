import { useEffect } from "react";
import type { ReactNode } from "react";

// Backdrop + dialog shared by the dish picker and the dish panel: a bottom sheet on a phone, a centred modal from sm up.
export function Sheet({
  weekday,
  rest,
  onClose,
  children,
}: {
  weekday: string; // lowercase, shown bold and capitalised
  rest: string; // e.g. ", márc. 6. · Ebéd"
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-30 flex items-end justify-center bg-black/35 sm:items-center sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={weekday + rest}
        className="max-h-[85vh] w-full overflow-y-auto rounded-t-2xl bg-white px-3.5 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 shadow-xl sm:max-w-md sm:rounded-2xl"
      >
        <div className="mb-2 flex items-start gap-2">
          <p className="min-w-0 flex-1 break-words pt-1 text-[13px] text-gray-500">
            <b className="capitalize text-gray-900">{weekday}</b>
            {rest}
          </p>
          <button
            type="button"
            aria-label="Bezárás"
            onClick={onClose}
            className="-mr-1 h-8 w-8 flex-none rounded-full text-xl leading-none text-gray-500 hover:bg-gray-100"
          >
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
