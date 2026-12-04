import { useQuery } from "@tanstack/react-query";

import {
  getProductPassport,
  getProductPassportModels,
  searchProductPassports,
} from "../../api/productPassports";

export const useProductPassportModels = (direction = "loco") =>
  useQuery({
    queryKey: ["product-passports", "models", direction],
    queryFn: () => getProductPassportModels(direction),
    staleTime: 5 * 60 * 1000,
  });

export const useProductPassportSearch = (
  modelId,
  productNumber,
  direction = "loco",
  enabled = true,
) =>
  useQuery({
    queryKey: [
      "product-passports",
      "search",
      direction,
      modelId,
      productNumber,
    ],
    queryFn: () => searchProductPassports(modelId, productNumber, direction),
    enabled: Boolean(modelId && enabled),
    staleTime: 60 * 1000,
  });

export const useProductPassport = (passportId, { refresh = false } = {}) =>
  useQuery({
    queryKey: ["product-passports", passportId],
    queryFn: () => getProductPassport(passportId),
    enabled: Boolean(passportId),
    ...(refresh ? { staleTime: 0, refetchOnMount: "always" } : {}),
  });
