import { AnimatedCollapse } from "../common/AnimatedCollapse";
import { ACTION_LABELS } from "../../constants/labels";
import { useRef, useState } from "react";
import { FileSourceModal } from "./FileSourceModal";
import { Plus, X, UploadCloud, Download } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useUnifiedFileManagement } from "../../hooks/useUnifiedFileManagement";
import { getFileIcon } from "../../utils/fileUtils.jsx";
import { DeleteConfirmDialog } from "../common/DeleteConfirmDialog";
import { FileValidationToast } from "../Toast/FileValidationToast";
import { LinkFileModal } from "../common/LinkFileModal";

export function BaseCompactFiles(props) {
  const { user } = useAuth();
  if (props.category === "warranty" && user?.restricted_access) return null;
  return <CompactFiles {...props} />;
}

const CompactFiles = ({
  caseId,
  isEditing,
  relatedField,
  category,
  onFilesUploaded,
}) => {
  const fileApi = useUnifiedFileManagement(caseId, {
    category: category,
    relatedField,
    onFilesUploaded,
  });

  const displayFiles = fileApi.files || [];
  const fileInputRef = useRef(null);
  const [isDragActive, setIsDragActive] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [fileToDelete, setFileToDelete] = useState(null);
  const [dismissedFileErrors, setDismissedFileErrors] = useState(null);
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [showChoiceModal, setShowChoiceModal] = useState(false);

  const showFileToast = !!fileApi.fileErrors?.length && fileApi.fileErrors !== dismissedFileErrors;

  const requestDeleteFile = (file) => {
    fileApi.resetDelete();
    setFileToDelete(file);
    setShowDeleteConfirm(true);
  };

  const confirmDeleteFile = async () => {
    if (!fileToDelete?.id) return;
    if (!(await fileApi.deleteFile(fileToDelete.id))) return;
    setShowDeleteConfirm(false);
    setFileToDelete(null);
  };

  const handleFilesChange = (e) => {
    if (!e.target.files || e.target.files.length === 0) return;
    fileApi.uploadFiles(e.target.files);
    e.target.value = "";
  };

  const handleDragIn = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (isEditing) setIsDragActive(true);
  };

  const handleDragOut = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);

    if (!isEditing) return;

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      fileApi.uploadFiles(e.dataTransfer.files);
    }
  };

  const handleAddClick = (e) => {
    if (e) e.stopPropagation();
    if (!isEditing) return;

    if (caseId) {
      setShowChoiceModal(true);
    } else {
      fileInputRef.current.click();
    }
  };

  return (
    <>
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFilesChange}
        className="hidden"
        multiple
      />

      {displayFiles.length === 0 ? (
        <AnimatedCollapse open={isEditing}>
          <div className="pt-2">
          <div
            onClick={handleAddClick}
            onDragEnter={handleDragIn}
            onDragLeave={handleDragOut}
            onDragOver={handleDragIn}
            onDrop={handleDrop}
            className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed p-2 text-gray-500 transition-all ${
              isDragActive
                ? "scale-[0.99] border-indigo-500 bg-indigo-50 text-indigo-600"
                : "border-gray-300 bg-gray-50 hover:border-indigo-400 hover:bg-indigo-50/20"
            }`}
          >
            <UploadCloud className="h-4 w-4 text-gray-400" />
            <span className="text-xs font-medium">
              Перетащите файлы сюда или кликните
            </span>
          </div>
          </div>
        </AnimatedCollapse>
      ) : (
          <div className="mt-2 flex flex-col gap-1.5">
            {displayFiles.map((file) => (
              <div
                key={file.id}
                className="group flex items-center justify-between rounded-lg border border-slate-200 bg-white px-2 py-1 shadow-sm transition-all hover:border-indigo-100"
              >
                <div className="flex min-w-0 items-center gap-2.5 overflow-hidden">
                  {getFileIcon(file.mime_type || file.type)}
                  <div className="flex items-baseline gap-2 truncate">
                    <button
                      onClick={() =>
                        fileApi.downloadFile(file.id, file.original_name)
                      }
                      className="truncate text-left text-[12px] font-bold text-gray-900 hover:text-indigo-600 hover:underline"
                      title={file.original_name || file.name}
                    >
                      {file.original_name || file.name}
                    </button>
                    <span className="shrink-0 text-[11px] text-slate-400">
                      {(
                        (file.size_bytes || file.size || 0) /
                        1024 /
                        1024
                      ).toFixed(2)}{" "}
                      MB
                    </span>
                  </div>
                </div>

                {/* Правая часть: Кнопки */}
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    onClick={() =>
                      fileApi.downloadFile(file.id, file.original_name)
                    }
                    className="p-1 text-slate-400 transition-colors hover:text-indigo-600"
                    title={ACTION_LABELS.downloadFile}
                  >
                    <Download className="h-4 w-4" />
                  </button>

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
            <AnimatedCollapse open={isEditing}>
              <div className="mt-1 flex items-center justify-between px-1">
                <button
                  onClick={handleAddClick}
                  className="flex items-center gap-1.5 text-[10px] font-bold tracking-wider text-indigo-600 uppercase antialiased transition-colors hover:text-indigo-800"
                >
                  <Plus className="h-3.5 w-3.5" /> {ACTION_LABELS.addMore}
                </button>
              </div>
            </AnimatedCollapse>
          </div>
      )}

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

      <FileValidationToast
        show={showFileToast}
        onClose={() => setDismissedFileErrors(fileApi.fileErrors)}
        errors={fileApi.fileErrors || []}
      />

      {/* Окно поиска по базе */}
      <LinkFileModal
        isOpen={showLinkModal}
        onClose={() => setShowLinkModal(false)}
        onSelect={fileApi.linkFileAsync}
        currentCaseId={caseId}
        category={category}
        relatedField={relatedField}
        currentFiles={displayFiles}
      />

      {showChoiceModal && (
        <FileSourceModal
          fileInputRef={fileInputRef}
          onClose={() => setShowChoiceModal(false)}
          onImport={() => setShowLinkModal(true)}
        />
      )}
    </>
  );
};
