import type { SettingItem, SettingItemIn } from "../../api/types";
import { NAME_REQUIRED } from "../../lib/mealsDraft";
import { SettingsListEditor } from "./SettingsListEditor";
import type { ListEditorText } from "./SettingsListEditor";

const TEXT: ListEditorText = {
  description: "Hányszor eszel egy nap, és hogy hívod őket.",
  inputLabel: (n) => `Étkezés neve (${n}.)`,
  placeholder: "Új étkezés",
  fallbackLabel: (n) => `${n}. étkezés`,
  addLabel: "+ Új étkezés",
  nameRequired: NAME_REQUIRED,
  inUseError: "Nem mentettem: a tervben használt étkezést nem lehet törölni.",
  saveError: "Az étkezéseket nem sikerült menteni.",
  inUseCode: "meal_in_use",
  blockedPrefix: "Nem törölhető, mert be van tervezve",
};

// The meals sheet: the shared list editor with the meals wording.
export function MealsEditor({
  meals,
  save,
  waiting,
  onCancel,
}: {
  meals: SettingItem[];
  save: (body: SettingItemIn[]) => Promise<SettingItem[]>;
  waiting: boolean;
  onCancel: () => void;
}) {
  return <SettingsListEditor items={meals} text={TEXT} save={save} waiting={waiting} onCancel={onCancel} />;
}
