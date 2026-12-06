import { api } from "../../api/client";
import type { SettingItem } from "../../api/types";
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
  onSaved,
  onCancel,
}: {
  meals: SettingItem[];
  onSaved: (saved: SettingItem[], removedAny: boolean) => void;
  onCancel: () => void;
}) {
  return <SettingsListEditor items={meals} text={TEXT} save={api.saveMeals} onSaved={onSaved} onCancel={onCancel} />;
}
