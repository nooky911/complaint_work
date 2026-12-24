import api from "./api.js";

const triggerDownload = (blobData, fileName, mimeType) => {
  const blob = mimeType
    ? new Blob([blobData], { type: mimeType })
    : blobData instanceof Blob
      ? blobData
      : new Blob([blobData]);
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  try {
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
  }
};

const getDownloadFilename = (contentDisposition, fallbackName) => {
  const extended = contentDisposition?.match(
    /(?:^|;)\s*filename\*\s*=\s*(?:"([^"]*)"|([^;]*))/i,
  );
  const encoded = (extended?.[1] ?? extended?.[2])?.trim()
    .match(/^utf-8'[^']*'(.*)$/i)?.[1];
  if (encoded) {
    try {
      const decoded = decodeURIComponent(encoded);
      if (decoded.trim()) return decoded;
    } catch {
      // Некорректное имя не должно мешать скачиванию файла
    }
  }

  const ordinary = contentDisposition?.match(
    /(?:^|;)\s*filename\s*=\s*(?:"((?:\\.|[^"\\])*)"|'([^']*)'|([^;]*))/i,
  );
  const fileName = ordinary?.[1]?.replace(/\\(["\\])/g, "$1") ??
    ordinary?.[2] ?? ordinary?.[3]?.trim();
  if (!fileName?.trim()) return fallbackName;

  try {
    return decodeURIComponent(fileName);
  } catch {
    // Обычное имя может содержать знак процента без кодирования
    return fileName;
  }
};

/** Скачивает ответ сервера с одним правилом выбора имени файла */
export const downloadBlobResponse = (response, fallbackName, mimeType) => {
  const fileName = getDownloadFilename(
    response.headers?.["content-disposition"],
    fallbackName,
  );
  triggerDownload(response.data, fileName, mimeType);
  return fileName;
};

export const rethrowDownloadError = async (error) => {
  // При скачивании JSON-ошибка тоже приходит как Blob
  const problem = error?.response?.data;
  if (problem instanceof Blob && problem.type.includes("json")) {
    const data = await problem
      .text()
      .then(JSON.parse)
      .catch(() => null);
    if (data) error.response.data = data;
  }
  throw error;
};

// Одинаковые имена у разных сканов не означают, что это один файл
export const attachmentKey = (file) =>
  file.attachment_key ?? file.existingFileId ?? file.id;

export const fileApi = {
  // Получение всех файлов случая
  getFiles: async (caseId) => {
    const response = await api.get(`/files/cases/${caseId}`);
    return response.data;
  },

  uploadFile: async (
    caseId,
    category,
    fileList,
    relatedField = null,
    skipExisting = false,
  ) => {
    const filesArray = Array.from(fileList || []);

    if (filesArray.length === 0) throw new Error("No files provided");

    const formData = new FormData();
    if (skipExisting) formData.append("skip_existing", "true");
    formData.append("category", category);

    if (
      relatedField !== null &&
      relatedField !== undefined &&
      relatedField !== ""
    ) {
      formData.append("related_field", relatedField);
    }

    filesArray.forEach((file) => {
      formData.append("files", file);
    });

    const response = await api.post(
      `/files/cases/${caseId}/upload-files`,
      formData,
    );
    return response.data;
  },

  // Удаление файла
  deleteFile: async (fileId) => {
    await api.delete(`/files/${fileId}`);
  },

  // Скачивание файла
  downloadFile: async (fileId, fileName) => {
    const response = await api
      .get(`/files/${fileId}/download`, {
        responseType: "blob",
      })
      .catch(rethrowDownloadError);

    triggerDownload(response.data, fileName);
  },

  // Скачивание архива всех файлов
  downloadArchive: async (caseId, category) => {
    const formData = new FormData();
    formData.append("category", category);

    const response = await api
      .post(`/files/cases/${caseId}/archive`, formData, {
        responseType: "blob",
      })
      .catch(rethrowDownloadError);

    downloadBlobResponse(response, `${category}_files_${caseId}.zip`);
  },

  // Поиск уникальных файлов для переиспользования
  searchUniqueFiles: async (
    category,
    relatedField = null,
    query = null,
    direction = "loco",
  ) => {
    const params = new URLSearchParams({ category, direction });
    if (relatedField) params.append("related_field", relatedField);
    if (query) params.append("query", query);

    const response = await api.get(`/files/search/unique?${params.toString()}`);
    return response.data;
  },

  linkExistingFile: async (
    caseId,
    existingFileId,
    category,
    relatedField = null,
  ) => {
    const formData = new FormData();
    formData.append("existing_file_id", existingFileId);
    formData.append("category", category);
    if (relatedField) formData.append("related_field", relatedField);

    const response = await api.post(
      `/files/cases/${caseId}/link-file`,
      formData,
    );
    return response.data;
  },
};
