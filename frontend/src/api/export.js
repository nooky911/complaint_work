import api from "./api";
import { buildFilterParams } from "../utils/filterUtils";
import { downloadBlobResponse, rethrowDownloadError } from "./files.js";
import { message } from "antd";

// Экспорт случаев в Excel
export const exportCasesToExcel = async (
  filters = {},
  direction = "loco",
) => {
  try {
    const queryParams = buildFilterParams(filters);
    queryParams.delete("skip");
    queryParams.delete("limit");

    const response = await api.get(
      direction === "train"
        ? `/train/export?${new URLSearchParams({ filters: JSON.stringify(filters), search: filters.search || "" })}`
        : `/cases/export${queryParams.toString() ? "?" + queryParams : ""}`,
      {
        responseType: "blob",
      },
    ).catch(rethrowDownloadError);

    const filename = downloadBlobResponse(
      response,
      "export.xlsx",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );

    return { success: true, filename };
  } catch (error) {
    if (error.response?.status === 404) {
      message.error(
        "По вашим фильтрам ничего не найдено, нечего экспортировать",
      );
      throw new Error("Нет данных для экспорта");
    }

    // Показываем общую ошибку
    const errorMessage =
      error.response?.data?.detail || error.message || "Ошибка экспорта";
    message.error(`Ошибка экспорта: ${errorMessage}`);
    throw error;
  }
};
