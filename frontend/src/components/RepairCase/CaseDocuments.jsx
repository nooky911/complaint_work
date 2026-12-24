import { ColorBlock } from "../shared/ColorBlock";
import { CaseEmptyState } from "./CaseEmptyState";
import { useEffect, useRef, useState } from "react";
import { FileSourceModal } from "./FileSourceModal";
import {
  FileText,
  File,
  Plus,
  Archive,
  X,
  UploadCloud,
  Download,
} from "lucide-react";

import { LinkCaseModal } from "../common/LinkCaseModal";
import { useUnifiedFileManagement } from "../../hooks/useUnifiedFileManagement";
import {
  ACTION_LABELS,
  BLOCK_TITLES,
} from "../../constants/labels";
import { DeleteConfirmDialog } from "../common/DeleteConfirmDialog";
import { FileValidationToast } from "../Toast/FileValidationToast";
import { getFileIcon } from "../../utils/fileUtils.jsx";

export const CaseDocuments = ({
  caseId = null,
  isEditing,
  pendingFiles = [],
  onAddFiles,
  onRemoveFile,
  onFilesUploaded,
  onAddPendingLink,
}) => {
  const fileApi = useUnifiedFileManagement(caseId, {
    category: "primary",
    pendingFiles,
    onFilesUploaded,
  });
  const [dismissedFileErrors, setDismissedFileErrors] = useState(null);
  const fileInputRef = useRef(null);
  const [isDragActive, setIsDragActive] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [fileToDelete, setFileToDelete] = useState(null);
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [showChoiceModal, setShowChoiceModal] = useState(false);

  const isCreationMode = !caseId;
  const displayFiles = isCreationMode ? pendingFiles : fileApi.files;
  const refetchFiles = fileApi.refetch;

  const requestDeleteFile = (file) => {
    fileApi.resetDelete();
    setFileToDelete(file);
    setShowDeleteConfirm(true);
  };

  const confirmDeleteFile = async () => {
    if (!fileToDelete) return;

    if (isCreationMode) {
      onRemoveFile(fileToDelete);
      setShowDeleteConfirm(false);
      setFileToDelete(null);
      return;
    }

    if (!fileToDelete?.id) return;
    if (!(await fileApi.deleteFile(fileToDelete.id))) return;
    setShowDeleteConfirm(false);
    setFileToDelete(null);
  };

  const handleLinkFile = async (existingFileId, selectedFileObject) => {
    if (isCreationMode) {
      onAddPendingLink(selectedFileObject);
    } else {
      await fileApi.linkFileAsync(existingFileId);
    }
  };

  const handleAddClick = (e) => {
    if (e) e.stopPropagation();
    if (!isEditing) return;
    setShowChoiceModal(true);
  };

  const processFiles = async (fileList) => {
    if (fileList.length === 0) return;

    if (isCreationMode) {
      const errors = fileApi.validateFiles(fileList);

      if (errors.length > 0) {
        fileApi.setFileErrors(errors);
        return;
      }

      onAddFiles(fileList);
      return;
    }

    try {
      await fileApi.uploadFilesAsync(fileList);
    } catch {
      console.warn("Файлы не прошли валидацию");
    }
  };

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") setIsDragActive(true);
    else if (e.type === "dragleave") setIsDragActive(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
    if (e.dataTransfer.files?.length > 0)
      processFiles(Array.from(e.dataTransfer.files));
  };

  const showFooter = isEditing || (!isCreationMode && displayFiles.length > 1);

  const showFileToast =
    !!fileApi.fileErrors?.length && fileApi.fileErrors !== dismissedFileErrors;

  useEffect(() => {
    if (!isCreationMode && !isEditing) {
      refetchFiles();
    }
  }, [isCreationMode, isEditing, refetchFiles]);

  return (
    <>
      <ColorBlock
        joinedHeader
        blockTitle={BLOCK_TITLES.primary_docs}
        blockIcon={<FileText className="size-4" aria-hidden="true" />}
        blockColor="slate"
        contentClassName={
          displayFiles.length > 0
            ? "border-slate-200 bg-slate-200/60"
            : isDragActive
              ? "border-dashed border-indigo-500 bg-indigo-50"
              : "border-dashed border-slate-300 bg-slate-50/50"
        }
        headerActions={
          displayFiles.length > 0 && (
            <span className="ml-1 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
              {displayFiles.length}
            </span>
          )
        }
      >
        <div
          onDragEnter={isEditing ? handleDrag : undefined}
          onDragLeave={isEditing ? handleDrag : undefined}
          onDragOver={isEditing ? handleDrag : undefined}
          onDrop={isEditing ? handleDrop : undefined}
          className={displayFiles.length > 0 ? "relative p-3" : "relative"}
        >
          <input
            type="file"
            multiple
            className="hidden"
            ref={fileInputRef}
            onChange={(e) => {
              processFiles(Array.from(e.target.files));
              e.target.value = "";
            }}
          />

          {isDragActive ? (
            <div className="flex animate-pulse flex-col items-center justify-center py-10 text-indigo-600">
              <UploadCloud className="mb-2 h-12 w-12" />
              <p className="text-sm font-bold uppercase">
                Отпустите для загрузки
              </p>
            </div>
          ) : (
            <>
              {displayFiles.length === 0 ? (
                <CaseEmptyState icon={File} label="Нет прикрепленных файлов" compact>
                  {isEditing && (
                    /* ИСПРАВЛЕНО: Теперь вызывает наше меню выбора */
                    <button
                      onClick={handleAddClick}
                      className="mt-3 flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-900 shadow-sm transition-all hover:border-indigo-300 hover:bg-slate-50 active:scale-95"
                    >
                      <UploadCloud className="size-4 text-gray-400" aria-hidden="true" />
                      Перетащите файлы сюда или кликните
                    </button>
                  )}
                </CaseEmptyState>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {displayFiles.map((file, idx) => (
                    <div
                      key={idx}
                      className="group flex items-center justify-between rounded-lg border border-slate-200 bg-white px-2 py-1 shadow-sm transition-all hover:border-indigo-100"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {getFileIcon(
                          file.mime_type || file.type,
                          file.original_name || file.name,
                        )}
                        <div className="flex items-baseline gap-2 truncate">
                          <button
                            onClick={() =>
                              !isCreationMode &&
                              fileApi.downloadFile(file.id, file.original_name)
                            }
                            disabled={isCreationMode}
                            className={`truncate text-[12px] font-bold ${
                              isCreationMode
                                ? "cursor-default text-gray-900"
                                : "text-left text-gray-900 hover:text-indigo-600 hover:underline"
                            }`}
                          >
                            {file.original_name || file.name}
                          </button>
                          <span className="text-[11px] text-slate-400">
                            {(
                              (file.size_bytes || file.size) /
                              1024 /
                              1024
                            ).toFixed(2)}{" "}
                            MB
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {!isCreationMode && (
                          <button
                            onClick={() =>
                              fileApi.downloadFile(file.id, file.original_name)
                            }
                            className="p-1 text-slate-400 transition-colors hover:text-indigo-600"
                            title={ACTION_LABELS.downloadFile}
                          >
                            <Download className="h-4 w-4" />
                          </button>
                        )}

                        {/* Кнопка удаления */}
                        {isEditing && (
                          <button
                            onClick={() => requestDeleteFile(file)}
                            className="rounded p-1 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                            title={ACTION_LABELS.delete}
                          >
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}

                  {showFooter && (
                    <div className="mt-1 flex items-center justify-between px-1">
                      {isEditing ? (
                        <button
                          onClick={handleAddClick}
                          className="flex items-center gap-1.5 text-[10px] font-bold tracking-wider text-indigo-600 uppercase antialiased transition-colors hover:text-indigo-800"
                        >
                          <Plus className="h-3.5 w-3.5" />{" "}
                          {ACTION_LABELS.addMore}
                        </button>
                      ) : (
                        <div />
                      )}

                      {!isCreationMode && displayFiles.length > 1 && (
                        <button
                          onClick={fileApi.downloadArchive}
                          className="flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-600 shadow-sm transition-all hover:border-indigo-300 hover:text-indigo-600 active:scale-95"
                        >
                          <Archive className="h-3.5 w-3.5" /> СКАЧАТЬ ВСЕ ФАЙЛЫ
                          (ZIP)
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </ColorBlock>
      <FileValidationToast
        show={showFileToast}
        onClose={() => setDismissedFileErrors(fileApi.fileErrors)}
        errors={fileApi.fileErrors || []}
      />

      <DeleteConfirmDialog
        show={showDeleteConfirm}
        fileName={fileToDelete?.original_name || fileToDelete?.name}
        isDeleting={fileApi.isDeleting}
        message={fileApi.deleteError}
        onCancel={() => {
          setShowDeleteConfirm(false);
          setFileToDelete(null);
        }}
        onConfirm={confirmDeleteFile}
      />

      {/* Модалка импорта первички из другого случая */}
      <LinkCaseModal
        isOpen={showLinkModal}
        onClose={() => setShowLinkModal(false)}
        onSelect={handleLinkFile}
        currentCaseId={caseId}
        currentFiles={displayFiles}
        validateFiles={fileApi.validateFiles}
      />

      {showChoiceModal && (
        <FileSourceModal copy
          fileInputRef={fileInputRef}
          onClose={() => setShowChoiceModal(false)}
          onImport={() => setShowLinkModal(true)}
        />
      )}
    </>
  );
};
