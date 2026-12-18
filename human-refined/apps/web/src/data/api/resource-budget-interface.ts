import { configureResourceBudgets, resourceBudgets, type ResourceBudgets } from "../../../../../packages/design-core/resources/resource-budgets";
import { HttpApiClient } from "./http-api-client";

export async function loadResourceBudgets(): Promise<ResourceBudgets> {
  const response = await new HttpApiClient().request<ResourceBudgets, undefined>({ method: "GET", path: "/api/resource-budgets" });
  configureResourceBudgets(response.body);
  return { ...resourceBudgets };
}
