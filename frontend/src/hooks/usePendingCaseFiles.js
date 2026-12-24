import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { uploadPendingCaseFiles } from "../api/pendingCaseFiles";

export function usePendingCaseFiles() {
  const [pendingFiles, setPendingFiles] = useState([]);
  const queryClient = useQueryClient();

  const addPendingFiles = (fileList) => {
    const newFiles = Array.from(fileList).map((f) => {
      if (f.size_bytes !== undefined) return f;

      const fileSize = f.size || f.file?.size || 0;

      return {
        file: f.file ?? f,
        category: "primary",
        name: f.name || f.file?.name,
        original_name: f.name || f.file?.name,
        size: fileSize,
        size_bytes: fileSize,
        file_size: fileSize,
        type: f.type || f.file?.type,
        mime_type: f.type || f.file?.type,
      };
    });
    setPendingFiles((prev) => [...prev, ...newFiles]);
  };

  const addPendingLink = (file) =>
    setPendingFiles((prev) => [
      ...prev,
      { ...file, existingFileId: file.id, isLink: true, isPending: true },
    ]);

  const removePendingFile = (fileToRemove) => {
    setPendingFiles((prev) => prev.filter((item) => item !== fileToRemove));
  };

  const uploadPending = async (caseId) => {
    if (!pendingFiles.length) return;
    try {
      await uploadPendingCaseFiles(caseId, pendingFiles, setPendingFiles);
    } finally {
      void queryClient.invalidateQueries({ queryKey: ["files", caseId] });
    }
  };

  return { pendingFiles, addPendingFiles, addPendingLink, removePendingFile, uploadPending };
}
