import { NavLink, useLocation } from "react-router-dom";
import { todayIso } from "../lib/dates";
import { useKifliEnabled } from "../lib/kifliSwitch";
import { navShoppingPath } from "../lib/shoppingLink";

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-11 items-center rounded-md px-3 text-sm font-medium ${
    isActive ? "bg-green-100 text-green-800" : "text-gray-700 hover:bg-gray-100"
  }`;

export function AppNav({ today = todayIso() }: { today?: string } = {}) {
  const location = useLocation();
  const kifliEnabled = useKifliEnabled();
  return (
    <header className="border-b border-gray-200 bg-white">
      <div className="mx-auto flex w-full max-w-6xl items-center gap-4 px-4 py-1 sm:px-6">
        <span className="whitespace-nowrap text-lg font-bold text-green-700">Mi lesz ma?</span>
        <nav aria-label="Fő menü" className="flex gap-2">
          <NavLink to="/" end className={linkClass}>
            Terv
          </NavLink>
          <NavLink to="/etelek" className={linkClass}>
            Ételek
          </NavLink>
          {kifliEnabled && (
            <NavLink to={navShoppingPath(location.pathname, location.search, today)} className={linkClass}>
              Bevásárlás
            </NavLink>
          )}
        </nav>
      </div>
    </header>
  );
}
