import api from "./api";
import { downloadBlobResponse, rethrowDownloadError } from "./files.js";

export const getProductPassportModels = async (direction = "loco") => {
  const response = await api.get("/product-passports/models", {
    params: { direction },
  });
  return response.data;
};

export const searchProductPassports = async (
  modelId,
  productNumber,
  direction = "loco",
) => {
  const response = await api.get("/product-passports/search", {
    params: {
      model_id: modelId,
      direction,
      product_number: productNumber,
    },
  });
  return response.data;
};

export const getProductPassport = async (passportId) => {
  const response = await api.get(`/product-passports/${passportId}`);
  return response.data;
};

export const exportProductPassport = async (passportId) => {
  const response = await api
    .get(`/product-passports/${passportId}/export`, { responseType: "blob" })
    .catch(rethrowDownloadError);
  downloadBlobResponse(response, `Паспорт_${passportId}.xlsx`);
};
