import { CaseControlButton, DeleteCaseButton } from "../../components/shared/CaseFormWindow";
import { UnderlinedTabs } from "../../components/common/UnderlinedTabs";
import { shakeInvalidFields } from "../../utils/fieldValidationFeedback";
import {
  usePassportComposition,
  resetLocoPassportInstances,
} from "../../hooks/api/usePassportComposition";
import { PassportCompositionWarning } from "../../components/equipment/PassportCaseEquipment";
import { useCaseNotesEdit } from "../../hooks/useCaseNotesEdit";
import { CaseNotes } from "../../components/RepairCase/CaseNotes";
import { canControlCase } from "../../hooks/api/useCaseControl";
import {
  ACTION_LABELS,
  CASE_VIEW_LABELS,
  SHARED_LABELS,
} from "../../constants/labels";
import { useState, useEffect } from "react";
import { useCaseTabs } from "../../hooks/useCaseTabs";
import { Edit, Pencil, Save, X } from "lucide-react";
import { useEditFileUploads } from "../../hooks/useUnifiedFileManagement";
import { DeleteConfirmDialog } from "../../components/common/DeleteConfirmDialog";

import { CaseDeleteConfirmation } from "../../components/shared/CaseDeleteConfirmation";
import { isCaseLockedByOther } from "../../utils/caseLock";
import { formatBusinessDateTime, formatFullName } from "../../utils/formatters";
import { canEditLocoCase } from "../../utils/userSections";
import { useRepairCaseForm } from "../hooks/useRepairCaseForm";
import { useBodyScrollLock } from "../../hooks/useBodyScrollLock";
import { CaseDocuments } from "../../components/RepairCase/CaseDocuments";
import { TabButton } from "../../components/Components";
import { getStatusConfig } from "../../utils/statusHelpers";
import { useBusinessDate } from "../../hooks/useBusinessDate";
import { CaseHeader } from "../../components/RepairCase/CaseHeader";
import { GeneralInfo } from "../../components/RepairCase/GeneralInfo";
import {
  LocoFaultyEquipmentBlock as FaultyEquipmentBlock,
  LocoRepairExecutionBlock as RepairExecutionBlock,
} from "../equipment/components/LocoEquipmentEditors";
import { getCurrentSupplierPreview } from "../utils/caseFormData";
import { WarrantyWork } from "../../components/RepairCase/WarrantyWork";
import { TtnBlocks } from "../../components/RepairCase/TtnBlocks";
import { CaseValidationToast } from "../../components/Toast/CaseValidationToast";
import { ErrorToast } from "../../components/Toast/ErrorToast";

export function RepairCaseDetails({
  repairCase,
  onClose,
  onUpdate,
  onDelete,
  currentUser,
  caseIndex,
  initialTab = "details",
  initialTaskId,
}) {
  const businessDate = useBusinessDate();
  const showNotes = canControlCase(currentUser, "loco");
  const restricted = !!currentUser?.restricted_access;
  const {
    tab: activeTab,
    selectTab: setActiveTab,
    visited,
    scrollRef,
    contentRef,
  } = useCaseTabs(initialTab);
  const [showToast, setShowToast] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [serverError, setServerError] = useState({ show: false, message: "" });
  const notes = useCaseNotesEdit(repairCase?.id, (message) =>
    setServerError({ show: true, message }),
  );
  const { notesOnly, setNotesOnly, savingNotes, cancelNotes, saveNotes } =
    notes;

  const {
    isEditing,
    loading,
    saving,
    editData,
    references,
    allEquipment,
    users,
    faultyHierarchy,
    validation,
    handleEditClick,
    handleCancelEdit,
    handleSave,
    updateField,
    updateWarrantyField,
    handleEquipmentSelect,
    showError,
    setShowError,
  } = useRepairCaseForm(repairCase, onUpdate, currentUser);

  const passportComposition = usePassportComposition(
    isEditing ? editData?.passport_id : null,
    () => {
      resetLocoPassportInstances(editData, updateField);
      setActiveTab("details");
    },
  );

  const fileSession = useEditFileUploads({
    caseId: repairCase?.id,
    editing: isEditing,
    disabled: saving,
    onCancel: async () => {
      await handleCancelEdit();
      cancelNotes();
    },
    onClose: async () => {
      if (isEditing) await handleCancelEdit();
      onClose();
    },
    onError: (message) => setServerError({ show: true, message }),
  });

  const canEdit = canEditLocoCase(currentUser, repairCase);

  // Проверка блокировки другими пользователями
  const [lockClock, setLockClock] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setLockClock(Date.now()), 10000);
    return () => clearInterval(timer);
  }, []);
  const isLockedByOther = isCaseLockedByOther(
    repairCase,
    currentUser?.id,
    lockClock,
  );
  const lockerName = repairCase.locked_by?.full_name
    ? formatFullName(repairCase.locked_by.full_name)
    : "Другой пользователь";

  // Блок скролл body только когда модальное окно реально открыто
  useBodyScrollLock(!!repairCase);

  useEffect(() => {
    const handleBeforeUnload = (e) => {
      if (isEditing || notesOnly) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isEditing, notesOnly]);

  if (!repairCase) return null;

  const onAttemptSave = async () => {
    if (isEditing && passportComposition.changed) return;
    if (fileSession.busy || savingNotes) return;
    if (notesOnly) return saveNotes();
    if (validation.hasErrors) {
      setShowError(true);
      setShowToast(true);
      return;
    }
    try {
      const payload = showNotes ? notes.preparePayload() : {};
      if (!payload) return;
      if (await handleSave(payload)) {
        await notes.afterSave(payload);
        setShowToast(false);
      }
    } catch (err) {
      console.error("Ошибка при сохранении:", err);
    }
  };

  const confirmDelete = async () => {
    setDeleting(true);
    try {
      await onDelete(repairCase.id, repairCase.revision);
      setShowDeleteConfirm(false);
      onClose();
    } catch (error) {
      setServerError({
        show: true,
        message: error.response?.data?.detail || "Не удалось удалить случай",
      });
      setShowDeleteConfirm(false);
    } finally {
      setDeleting(false);
    }
  };

  const status = getStatusConfig(repairCase, businessDate, currentUser?.case_status_rules);
  const displayId = caseIndex || repairCase.id;
  const currentData = isEditing ? editData : repairCase;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      {isEditing && (
        <CaseValidationToast
          show={showToast}
          onClose={() => setShowToast(false)}
          validation={validation}
        />
      )}

      {serverError.show && (
        <ErrorToast
          show={serverError.show}
          onClose={() => setServerError({ show: false, message: "" })}
          title="Ошибка"
          message={serverError.message}
        />
      )}

      <div
        data-case-window
        className="relative flex max-h-[95vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <CaseHeader
          repairCase={repairCase}
          displayId={displayId}
          status={restricted ? null : status}
          isEditing={isEditing}
          references={references}
          ownerError={showError && validation.isOwnerMissing}
          editData={editData}
          supplierPreview={getCurrentSupplierPreview(editData)}
          onClose={fileSession.requestClose}
          currentUser={currentUser}
          users={users}
          updateField={updateField}
        />

        <PassportCompositionWarning {...passportComposition} />

        <UnderlinedTabs
          activeTab={activeTab}
          className="flex gap-8 border-b border-gray-200 bg-gray-50 px-6 pt-2"
        >
          <TabButton
            active={activeTab === "details"}
            onClick={() => setActiveTab("details")}
            label={SHARED_LABELS.general}
          />
          <TabButton
            active={activeTab === "reclamation"}
            onClick={() => setActiveTab("reclamation")}
            label={SHARED_LABELS.warranty}
          />
          {!restricted && (
            <TabButton
              active={activeTab === "movement"}
              onClick={() => setActiveTab("movement")}
              label={SHARED_LABELS.movement}
            />
          )}
          {showNotes && (
            <TabButton
              active={activeTab === "notes"}
              onClick={() => setActiveTab("notes")}
              label={CASE_VIEW_LABELS.notes}
            />
          )}
        </UnderlinedTabs>

        <div
          ref={scrollRef}
          data-case-scroll-area
          className="custom-scrollbar flex-1 overflow-y-auto bg-white p-6 [scrollbar-gutter:stable]"
          style={{ willChange: "transform" }}
        >
          <div ref={contentRef}>
            {/* Сохраняем загрузку и проверку оборудования при переключении вкладок */}
            <div hidden={activeTab !== "details"} className="space-y-3">
              <GeneralInfo
                isEditing={isEditing}
                currentData={currentData}
                repairCase={repairCase}
                updateField={updateField}
                references={references}
                showError={showError}
                validation={validation}
              />
              <FaultyEquipmentBlock
                isEditing={isEditing}
                repairCase={repairCase}
                currentData={currentData}
                updateField={updateField}
                references={references}
                allEquipment={allEquipment}
                handleEquipmentSelect={handleEquipmentSelect}
                isHardBlocked={validation.isRepairTypeBlocked}
                showError={showError}
                validation={validation}
              />
              <RepairExecutionBlock
                isEditing={isEditing}
                repairCase={repairCase}
                currentData={currentData}
                updateField={updateField}
                references={references}
                allEquipment={allEquipment}
                faultyHierarchy={faultyHierarchy}
                showError={showError}
                validation={validation}
              />
              {!restricted && (
                <CaseDocuments
                  caseId={repairCase.id}
                  isEditing={isEditing}
                  onFilesUploaded={fileSession.recordUploads}
                />
              )}
            </div>
            {activeTab === "reclamation" && (
              <WarrantyWork
                showError={showError}
                isEditing={isEditing}
                currentData={currentData}
                repairCase={repairCase}
                updateWarrantyField={updateWarrantyField}
                references={references}
                caseId={repairCase.id}
                onFilesUploaded={fileSession.recordUploads}
              />
            )}
            {!restricted && activeTab === "movement" && (
              <TtnBlocks
                joinedHeader
                isEditing={isEditing}
                ttnData={currentData}
                updateField={updateField}
                showError={showError}
                validation={validation}
                references={references}
                caseId={repairCase.id}
                onFilesUploaded={fileSession.recordUploads}
              />
            )}
            {showNotes && visited.has("notes") && (
              <div hidden={activeTab !== "notes"}>
                <CaseNotes
                  caseId={repairCase.id}
                  active={activeTab === "notes"}
                  initialTaskId={initialTaskId}
                  editing={isEditing || notesOnly}
                  editor={notes.fields}
                  saving={saving || savingNotes}
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-gray-200 bg-gray-50 px-6 py-3">
          <div>
            {!isEditing && !notesOnly && canEdit && (
              <DeleteCaseButton
                caseId={repairCase.id}
                disabled={deleting}
                onClick={() => setShowDeleteConfirm(true)}
              />
            )}
          </div>

          <div className="flex items-center gap-3">
            {!isEditing && !notesOnly && !restricted &&
              (repairCase.last_edited_at ||
                repairCase.last_edited_by_name) && (
                <p className="flex min-w-0 flex-col items-end text-right text-xs leading-4 text-slate-500">
                  <span className="inline-flex items-center gap-1.5">
                    <Pencil
                      className="size-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span>
                      Изменено:{" "}
                      {formatFullName(repairCase.last_edited_by_name) ||
                        CASE_VIEW_LABELS.system}
                    </span>
                  </span>
                  {repairCase.last_edited_at ? (
                    <time dateTime={repairCase.last_edited_at}>
                      {formatBusinessDateTime(repairCase.last_edited_at)}
                    </time>
                  ) : (
                    <span>(дата неизвестна)</span>
                  )}
                </p>
              )}
            {showNotes && <CaseControlButton key={repairCase.id} caseId={repairCase.id} />}
            {isEditing || notesOnly ? (
              <>
                <button
                  onClick={notesOnly ? cancelNotes : fileSession.requestCancel}
                  disabled={saving || savingNotes || fileSession.busy}
                  className="flex items-center gap-2 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 disabled:opacity-50"
                >
                  <X className="h-4 w-4" /> {ACTION_LABELS.cancel}
                </button>
                <button
                  onClick={(event) => {
                    shakeInvalidFields(
                      event.currentTarget.closest("[data-case-window]"),
                    );
                    onAttemptSave();
                  }}
                  disabled={
                    saving ||
                    savingNotes ||
                    fileSession.busy ||
                    passportComposition.changed
                  }
                  className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white shadow-md transition-all ${
                    saving
                      ? "cursor-not-allowed bg-slate-300 opacity-80 shadow-none"
                      : "bg-green-600 hover:bg-green-700 active:scale-95"
                  }`}
                >
                  {saving || savingNotes ? (
                    "Сохранение..."
                  ) : (
                    <>
                      <Save className="h-4 w-4" /> {ACTION_LABELS.save}
                    </>
                  )}
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={fileSession.requestClose}
                  className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100"
                >
                  {ACTION_LABELS.close}
                </button>
                {(canEdit || showNotes) && (
                  <div className="group relative">
                    <button
                      onClick={() => {
                        if (canEdit) handleEditClick();
                        else {
                          setActiveTab("notes");
                          setNotesOnly(true);
                        }
                      }}
                      disabled={loading || (canEdit && isLockedByOther)}
                      className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white shadow-md transition-all ${
                        canEdit && isLockedByOther
                          ? "cursor-not-allowed bg-gray-400"
                          : "bg-[#245BC5] hover:bg-[#1D4CA8] active:scale-95"
                      } disabled:opacity-50`}
                    >
                      <Edit className="h-4 w-4" /> {ACTION_LABELS.edit}
                    </button>
                    {canEdit && isLockedByOther && (
                      <div className="absolute right-0 bottom-full mb-2 hidden rounded bg-black/80 px-2 py-1 text-[10px] whitespace-nowrap text-white group-hover:block">
                        Сейчас редактирует: {lockerName}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <DeleteConfirmDialog {...fileSession.confirmation} />
      <CaseDeleteConfirmation
        show={showDeleteConfirm}
        deleting={deleting}
        onCancel={() => setShowDeleteConfirm(false)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
