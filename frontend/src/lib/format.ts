import type { BaseUnit, Unit } from "../api/types";

function trimDecimals(n: number, decimals: number): string {
  const f = 10 ** decimals;
  return String(Math.round(n * f) / f).replace(".", ",");
}

export function formatQuantity(amount: number, unit: BaseUnit): string {
  if (unit === "g" && amount >= 1000) return `${trimDecimals(amount / 1000, 2)} kg`;
  if (unit === "ml" && amount >= 1000) return `${trimDecimals(amount / 1000, 2)} l`;
  return `${trimDecimals(amount, 1)} ${unitLabel(unit)}`;
}

export function formatHuf(n: number): string {
  const grouped = String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${grouped} Ft`;
}

export function unitLabel(unit: Unit): string {
  return unit === "pcs" ? "db" : unit;
}
