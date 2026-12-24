import { FEEDBACK_LABELS } from "../constants/labels";
import { useState, useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient, useIsMutating } from "@tanstack/react-query";

import { fileApi } from "../api/files";
import { formatApiError } from "../utils/formatters";
import { useToast } from "./useToast";

export const useUnifiedFileManagement = (caseId, options = {}) => {
  const {
    category = "primary",
    relatedField = null,
    pendingFiles = [],
    onFilesUploaded,
  } = options;

  const queryClient = useQueryClient();
  const { showError } = useToast();
  const [fileErrors, setFileErrors] = useState([]);

  const allFilesQueryKey = ["files", caseId];

  const {
    data: allFiles = [],
    refetch,
  } = useQuery({
    queryKey: allFilesQueryKey,
    queryFn: () => fileApi.getFiles(caseId),
    enabled: !!caseId,
  });

  const filterFiles = (files) => files.filter((file) =>
    file.category === category && (!relatedField || file.related_field === relatedField),
  );

  const validateFiles = (fileList, currentFiles = caseId ? allFiles : pendingFiles) => {
    const errors = [];
    const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15 MB
    const MAX_CASE_SIZE_MB = 100;

    // Разрешенные расширения
    const documents = ["pdf", "jpg", "jpeg", "png", "msg", "eml"];
    const primary = [
        ...documents,
        "jfif",
        "doc",
        "docx",
        "txt",
        "csv",
        "rtf",
        "mp4",
        "mpeg",
        "avi",
        "mov",
        "wmv",
        "webm",
        "3gpp",
        "zip",
        "rar",
        "7z",
        "webp",
        "rpm",
    ];
    const currentAllowedExtensions = category === "primary" ? primary : documents;

    const currentTotalSize = currentFiles.reduce(
      (acc, f) => acc + (f.size_bytes ?? f.size ?? 0),
      0,
    );
    let newFilesSize = 0;

    Array.from(fileList).forEach((file) => {
      const size = file.size_bytes ?? file.size;
      const name = file.original_name ?? file.name;
      if (size === 0) errors.push(`Файл "${name}" пустой`);
      if (size > MAX_FILE_SIZE) {
        errors.push(`"${name}" слишком велик (макс. 15 МБ)`);
      }
      const ext = name.split(".").pop().toLowerCase();
      if (!currentAllowedExtensions.includes(ext)) {
        errors.push(`Формат .${ext} не поддерживается`);
      }
      newFilesSize += size;
    });

    if (currentTotalSize + newFilesSize > MAX_CASE_SIZE_MB * 1024 * 1024) {
      errors.push(`Превышен общий лимит файлов для случая (${MAX_CASE_SIZE_MB} МБ)`);
    }

    return errors;
  };

  // Загрузка файлов через React Query
  const uploadMutation = useMutation({
    mutationKey: ["case-file-upload", caseId],
    mutationFn: async (fileList) => {
      const currentFiles = await queryClient.fetchQuery({
        queryKey: allFilesQueryKey,
        queryFn: () => fileApi.getFiles(caseId),
        staleTime: 0,
      });
      const errors = validateFiles(fileList, currentFiles);
      if (errors.length > 0) {
        const err = new Error("FILE_VALIDATION_ERROR");
        err.validationErrors = errors;
        throw err;
      }
      return fileApi.uploadFile(caseId, category, fileList, relatedField);
    },
    onSuccess: (uploadedFiles) => {
      onFilesUploaded?.(uploadedFiles);
      setFileErrors([]);
      queryClient.invalidateQueries({ queryKey: allFilesQueryKey });
    },
    onError: (error) => {
      const validationErrors = error?.validationErrors;
      if (Array.isArray(validationErrors) && validationErrors.length > 0) {
        setFileErrors(validationErrors);
        return;
      }

      const serverErrorRaw =
        error?.response?.data?.detail ||
        error?.message ||
        "Ошибка сервера при загрузке";

      const serverError = Array.isArray(serverErrorRaw)
        ? serverErrorRaw.map((e) => {
            const msg = typeof e === "string" ? e : e?.msg;
            if (msg?.includes("Неподдерживаемый формат файла")) {
              return "Неподдерживаемый формат файла";
            }
            if (msg?.includes("Размер файла превышает")) {
              return "Размер файла превышает допустимый лимит (15 МБ)";
            }
            if (msg?.includes("Файл не должен быть пустым")) {
              return "Файл не должен быть пустым";
            }
            if (msg?.includes("Expected UploadFile")) {
              return "Ошибка загрузки: неверный формат данных";
            }
            return msg || JSON.stringify(e);
          })
        : [serverErrorRaw];

      const processedErrors = serverError.map((error) => {
        if (
          typeof error === "string" &&
          error.includes("Неподдерживаемый формат файла для категории")
        ) {
          return "Неподдерживаемый формат файла";
        }
        return error;
      });

      setFileErrors(processedErrors);
    },
  });

  // Сохранение и выход из формы ждут и удаления, и привязки документа.
  const deleteMutation = useMutation({
    mutationKey: ["case-file-upload", caseId],
    mutationFn: (id) => fileApi.deleteFile(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: allFilesQueryKey }),
  });

  const linkMutation = useMutation({
    mutationKey: ["case-file-upload", caseId],
    mutationFn: (id) => fileApi.linkExistingFile(caseId, id, category, relatedField),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: allFilesQueryKey }),
  });

  return {
    files: filterFiles(allFiles),
    isDeleting: deleteMutation.isPending,
    deleteError: deleteMutation.error
      ? formatApiError(deleteMutation.error, "Не удалось удалить файл. Повторите попытку.")
      : undefined,
    resetDelete: deleteMutation.reset,
    deleteFile: async (id) => {
      try {
        await deleteMutation.mutateAsync(id);
        return true;
      } catch {
        // Оставляем окно открытым: ошибку и повтор показывает DeleteConfirmDialog.
        return false;
      }
    },
    linkFileAsync: (id) => linkMutation.mutateAsync(id),
    fileErrors,
    setFileErrors,
    validateFiles,
    uploadFiles: (files) => uploadMutation.mutate(Array.from(files)),
    uploadFilesAsync: (files) => uploadMutation.mutateAsync(Array.from(files)),
    downloadFile: async (id, name) => {
      try {
        await fileApi.downloadFile(id, name);
      } catch (error) {
        showError("Не удалось скачать файл", formatApiError(error, "Повторите попытку."));
      }
    },
    downloadArchive: async () => {
      try {
        await fileApi.downloadArchive(caseId, category);
      } catch (error) {
        showError("Не удалось скачать архив", formatApiError(error, "Повторите попытку."));
      }
    },
    refetch,
  };
};

/** Отслеживает только новые загрузки и подтверждает их удаление при отмене редактирования */
export function useEditFileUploads({ caseId, editing, disabled = false, onCancel, onClose, onError }) {
  const queryClient = useQueryClient();
  const uploadedIds = useRef(new Set());
  const cancelling = useRef(false);
  const [action, setAction] = useState(null);
  const [rollingBack, setRollingBack] = useState(false);
  const uploading = useIsMutating({ mutationKey: ["case-file-upload", caseId] }) > 0;

  useEffect(() => {
    if (!editing) uploadedIds.current.clear();
  }, [editing]);

  const recordUploads = (files) => {
    if (!caseId || !editing) return;
    for (const file of Array.isArray(files) ? files : []) {
      if (file?.id) uploadedIds.current.add(file.id);
    }
  };

  const requestExit = async (nextAction) => {
    if (disabled || cancelling.current) return;
    if (queryClient.isMutating({ mutationKey: ["case-file-upload", caseId] })) {
      onError(FEEDBACK_LABELS.waitForFiles);
      return;
    }
    if (editing && uploadedIds.current.size) {
      setAction(nextAction);
      return;
    }
    await (nextAction === "close" ? onClose() : onCancel());
  };

  const confirmExit = async () => {
    if (!action || disabled || cancelling.current) return;
    if (queryClient.isMutating({ mutationKey: ["case-file-upload", caseId] })) {
      onError(FEEDBACK_LABELS.waitForFiles);
      return;
    }
    cancelling.current = true;
    setRollingBack(true);
    try {
      const ids = [...uploadedIds.current];
      const results = await Promise.allSettled(ids.map((id) => fileApi.deleteFile(id)));
      results.forEach((result, index) => {
        if (result.status === "fulfilled" || result.reason?.response?.status === 404) {
          uploadedIds.current.delete(ids[index]);
        }
      });
      await queryClient.invalidateQueries({ queryKey: ["files", caseId] });
      if (uploadedIds.current.size) {
        setAction(null);
        onError("Не удалось удалить часть загруженных файлов. Редактирование не отменено. Повторите отмену.");
        return;
      }
      const completedAction = action;
      setAction(null);
      await (completedAction === "close" ? onClose() : onCancel());
    } catch {
      setAction(null);
      onError("Не удалось завершить отмену. Редактирование не закрыто.");
    } finally {
      cancelling.current = false;
      setRollingBack(false);
    }
  };

  return {
    recordUploads,
    busy: uploading || rollingBack,
    requestCancel: () => requestExit("cancel"),
    requestClose: () => requestExit("close"),
    confirmation: {
      show: !!action,
      fileName: null,
      title: "Выйти из режима редактирования?",
      message: "Файлы, загруженные в текущем режиме редактирования, будут удалены. Продолжить?",
      confirmLabel: "Да, выйти",
      cancelLabel: "Продолжить редактирование",
      busyLabel: "Удаление файлов...",
      isDeleting: rollingBack,
      onCancel: () => { if (!cancelling.current) setAction(null); },
      onConfirm: confirmExit,
    },
  };
}
