import { useEffect, useRef, useState } from "react";
import type { SettingItem, SettingItemIn } from "../../api/types";
import { addItem, blockedItems, blockedText, draftFrom, hasEmptyName, moveItem, removeItem, restoreBlocked, toBody } from "../../lib/listDraft";
import type { DraftItem, InUseCode } from "../../lib/listDraft";

export interface ListEditorText {
  description: string;
  inputLabel: (n: number) => string; // aria-label, n is 1-based
  placeholder: string;
  fallbackLabel: (n: number) => string;
  addLabel: string;
  nameRequired: string;
  inUseError: string;
  saveError: string;
  inUseCode: InUseCode;
  blockedPrefix: string;
  firstNote?: string; // small note under the first row
}

const ICON_BUTTON = "h-10 w-10 flex-none rounded-md border border-gray-300 bg-white text-base leading-none text-gray-800 hover:bg-gray-50 disabled:opacity-40 disabled:hover:bg-white";

// The editor behind the meals and team sheets: edits a draft of a settings list and saves it with one PUT.
export function SettingsListEditor({
  items,
  text,
  save: saveItems,
  waiting,
  onCancel,
}: {
  items: SettingItem[];
  text: ListEditorText;
  save: (body: SettingItemIn[]) => Promise<SettingItem[]>;
  waiting: boolean; // an earlier instance's save of this list is still running
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<DraftItem[]>(() => draftFrom(items));
  const [message, setMessage] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Map<string, string>>(() => new Map());
  const [saving, setSaving] = useState(false);
  const alive = useRef(true);
  const focusKey = useRef<string | null>(null);
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const wasWaiting = useRef(waiting);
  const locked = saving || waiting;

  // The earlier save ended: show the page's current list.
  useEffect(() => {
    if (wasWaiting.current && !waiting) {
      setDraft(draftFrom(items));
      setReasons(new Map());
      setMessage(null);
    }
    wasWaiting.current = waiting;
  }, [waiting, items]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (focusKey.current === null) return;
    inputs.current.get(focusKey.current)?.focus();
    focusKey.current = null;
  }, [draft]);

  const rename = (key: string, name: string) => setDraft((d) => d.map((m) => (m.key === key ? { ...m, name } : m)));

  const add = () => {
    const next = addItem(draft);
    focusKey.current = next[next.length - 1].key;
    setDraft(next);
  };

  const remove = (index: number) => {
    const id = draft[index].id;
    setDraft(removeItem(draft, index));
    if (id !== null) {
      setReasons((prev) => {
        const next = new Map(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const save = async () => {
    if (locked) return;
    setMessage(null);
    setReasons(new Map());
    if (hasEmptyName(draft)) {
      setMessage(text.nameRequired);
      return;
    }
    setSaving(true);
    try {
      await saveItems(toBody(draft));
    } catch (err) {
      if (!alive.current) return;
      const blocked = blockedItems(err, text.inUseCode);
      if (blocked) {
        setDraft((d) => restoreBlocked(d, items, blocked));
        setReasons(new Map(blocked.map((b) => [b.id, blockedText(text.blockedPrefix, b.dates)])));
        setMessage(text.inUseError);
      } else {
        setMessage(text.saveError);
      }
    } finally {
      if (alive.current) setSaving(false);
    }
  };

  return (
    <>
      <p className="mb-3 text-[13px] text-gray-500">{text.description}</p>
      <ul className="space-y-2">
        {draft.map((item, i) => {
          const label = item.name.trim() || text.fallbackLabel(i + 1);
          const reason = item.id === null ? undefined : reasons.get(item.id);
          return (
            <li key={item.key}>
              <div className="flex items-center gap-1.5">
                <input
                  ref={(el) => {
                    if (el) inputs.current.set(item.key, el);
                    else inputs.current.delete(item.key);
                  }}
                  type="text"
                  aria-label={text.inputLabel(i + 1)}
                  placeholder={text.placeholder}
                  maxLength={100}
                  readOnly={locked}
                  value={item.name}
                  onChange={(e) => rename(item.key, e.target.value)}
                  className="min-h-10 min-w-0 flex-1 rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-gray-900"
                />
                <button type="button" aria-label={`Feljebb: ${label}`} disabled={locked || i === 0} onClick={() => setDraft(moveItem(draft, i, -1))} className={ICON_BUTTON}>
                  ↑
                </button>
                <button type="button" aria-label={`Lejjebb: ${label}`} disabled={locked || i === draft.length - 1} onClick={() => setDraft(moveItem(draft, i, 1))} className={ICON_BUTTON}>
                  ↓
                </button>
                <button type="button" aria-label={`Törlés: ${label}`} disabled={locked || draft.length === 1} onClick={() => remove(i)} className={`${ICON_BUTTON} text-red-700`}>
                  ×
                </button>
              </div>
              {i === 0 && text.firstNote && <p className="mt-1 text-xs text-gray-500">{text.firstNote}</p>}
              {reason && <p className="mt-1 text-xs text-gray-500">{reason}</p>}
            </li>
          );
        })}
      </ul>
      <button type="button" disabled={locked} onClick={add} className="mt-2 min-h-10 rounded-md px-2 text-sm font-medium text-green-700 hover:bg-green-50 disabled:opacity-40 disabled:hover:bg-transparent">
        {text.addLabel}
      </button>
      {message && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {message}
        </p>
      )}
      <div className="mt-3 flex items-center gap-2 border-t border-gray-200 pt-3">
        <span className="flex-1" />
        <button type="button" onClick={onCancel} className="min-h-10 rounded-md border border-gray-300 bg-white px-4 text-sm font-medium text-gray-800 hover:bg-gray-50">
          Mégse
        </button>
        <button
          type="button"
          disabled={locked}
          onClick={() => void save()}
          className="min-h-10 rounded-md bg-green-700 px-4 text-sm font-semibold text-white hover:bg-green-800 disabled:opacity-60"
        >
          {locked ? "Mentés…" : "Mentés"}
        </button>
      </div>
    </>
  );
}
