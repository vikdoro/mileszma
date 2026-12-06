import { BrowserRouter, Route, Routes } from "react-router-dom";
import { RecipeEditPage } from "./pages/RecipeEditPage";
import { RecipesPage } from "./pages/RecipesPage";
import { ShoppingPage } from "./pages/ShoppingPage";

export function App() {
  return (
    <BrowserRouter>
      <main className="mx-auto max-w-3xl px-4 py-8">
        <Routes>
          <Route path="/" element={<RecipesPage />} />
          <Route path="/recipes/new" element={<RecipeEditPage />} />
          <Route path="/recipes/:id" element={<RecipeEditPage />} />
          <Route path="/shopping" element={<ShoppingPage />} />
        </Routes>
      </main>
    </BrowserRouter>
  );
}
