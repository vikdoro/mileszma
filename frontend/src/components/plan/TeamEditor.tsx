import { api } from "../../api/client";
import type { SettingItem } from "../../api/types";
import { SettingsListEditor } from "./SettingsListEditor";
import type { ListEditorText } from "./SettingsListEditor";

const TEXT: ListEditorText = {
  description: "Kik főznek nálatok. Az első te vagy: ha mást nem választasz, minden ételt te főzöl. Fiók nem kell, elég egy név.",
  inputLabel: (n) => `Név (${n}.)`,
  placeholder: "Új ember",
  fallbackLabel: (n) => `${n}. ember`,
  addLabel: "+ Új ember",
  nameRequired: "Mindenkinek kell név.",
  inUseError: "Nem mentettem: aki a tervben főz, azt nem lehet törölni.",
  saveError: "A csapatot nem sikerült menteni.",
  inUseCode: "cook_in_use",
  blockedPrefix: "Nem törölhető, mert ő főz",
  firstNote: "Ez te vagy: alapból te főzöl.",
};

// The team sheet: the shared list editor with the team wording.
export function TeamEditor({
  team,
  onSaved,
  onCancel,
}: {
  team: SettingItem[];
  onSaved: (saved: SettingItem[], removedAny: boolean) => void;
  onCancel: () => void;
}) {
  return <SettingsListEditor items={team} text={TEXT} save={api.saveTeam} onSaved={onSaved} onCancel={onCancel} />;
}
