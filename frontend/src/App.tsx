import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppNav } from "./components/AppNav";
import { DishEditPage } from "./pages/DishEditPage";
import { DishesPage } from "./pages/DishesPage";
import { PlanPage } from "./pages/PlanPage";
import { ShoppingPage } from "./pages/ShoppingPage";

export function AppRoutes() {
  return (
    <>
      <AppNav />
      <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
        <Routes>
          <Route path="/" element={<PlanPage />} />
          <Route path="/etelek" element={<DishesPage />} />
          <Route path="/etelek/uj" element={<DishEditPage />} />
          <Route path="/etelek/:id" element={<DishEditPage />} />
          <Route path="/bevasarlas" element={<ShoppingPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
