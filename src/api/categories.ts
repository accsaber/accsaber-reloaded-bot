import type { CategoryResponse } from "../types/api.js";
import { TTLCache } from "./cache.js";
import { apiGet } from "./client.js";

const cache = new TTLCache<CategoryResponse[]>(3_600_000);

export async function getCategories(): Promise<CategoryResponse[]> {
  const cached = cache.get();
  if (cached) return cached;

  const categories = await apiGet<CategoryResponse[]>("/categories");
  cache.set(categories);
  return categories;
}

export async function getCategoryById(
  id: string | null | undefined
): Promise<CategoryResponse | undefined> {
  if (!id) return undefined;
  const categories = await getCategories();
  return categories.find((c) => c.id === id);
}
