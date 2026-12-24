import { UnderlinedTabs } from "../../components/common/UnderlinedTabs";
import { BLOCK_TITLES, CASE_VIEW_LABELS, SHARED_LABELS } from "../../constants/labels";
import { usePassportComposition, clearedInstanceFields } from "../../hooks/api/usePassportComposition";
import { PassportCompositionWarning } from "../../components/equipment/PassportCaseEquipment";
import { useCaseNotesEdit } from "../../hooks/useCaseNotesEdit";
import { CaseNotes } from "../../components/RepairCase/CaseNotes";
import { canControlCase } from "../../hooks/api/useCaseControl";
import { useState } from "react";
import { useCaseTabs } from "../../hooks/useCaseTabs";
import { useBodyScrollLock } from "../../hooks/useBodyScrollLock";
import { CaseHeader } from "../../components/RepairCase/CaseHeader";
import { GeneralInfo } from "../../components/RepairCase/GeneralInfo";
import { FaultyEquipmentBlock } from "../../components/RepairCase/FaultyEquipmentBlock";
import { RepairExecutionBlock } from "../../components/RepairCase/RepairExecutionBlock";
import {
  CaseFormWindow,
  CaseFormActions,
} from "../../components/shared/CaseFormWindow";
import { TabButton } from "../../components/Components";
import { CaseValidationToast } from "../../components/Toast/CaseValidationToast";
import { CaseDeleteConfirmation } from "../../components/shared/CaseDeleteConfirmation";
import { ErrorToast } from "../../components/Toast/ErrorToast";
import { WarrantyWork } from "../../components/RepairCase/WarrantyWork";
import { TtnBlocks } from "../../components/RepairCase/TtnBlocks";
import { CaseDocuments } from "../../components/RepairCase/CaseDocuments";

import { useEditFileUploads } from "../../hooks/useUnifiedFileManagement";
import { DeleteConfirmDialog } from "../../components/common/DeleteConfirmDialog";

import { getStatusConfig } from "../../utils/statusHelpers";
import { useBusinessDate } from "../../hooks/useBusinessDate";
import { useCaseValidation } from "../../hooks/useCaseValidation";
import { useTrainCaseForm } from "../hooks/useTrainCaseForm";
import { useTrainPassport } from "../hooks/useTrainPassport";
import { useTrainEquipment } from "../hooks/useTrainEquipment";
import { TrainIdentityFields } from "./TrainIdentityFields";
import {
  TrainEquipmentEditor,
  TrainReplacementEditor,
} from "./TrainEquipmentEditor";

/** Собирает поездные адаптеры и общие блоки окна случая */
export default function TrainCaseForm({
  initial,
  references: sourceReferences,
  onClose,
  onSaved,
  initialTab = "details",
  initialTaskId,
}) {
  useBodyScrollLock();
  const r = { ...sourceReferences, repair_types: (sourceReferences.repair_types || []).filter((item) => item.id !== 8) };
  const form = useTrainCaseForm({ initial, onClose, onSaved });
  const query = useTrainPassport(form.data, form.setData);
  const equipment = useTrainEquipment(form, r, query.passport);
  const {
    data,
    editing,
    busy,
    error,
    setError,
    pendingFiles,
    addPendingFiles,
    addPendingLink,
    removePendingFile,
    updateWarrantyField,
    updateWaybillField,
    user,
    id,
    update,
    startEdit,
    close,
    save,
    cancel,
  } = form;
  const businessDate = useBusinessDate();
  const notes = useCaseNotesEdit(id, setError);
  const { notesOnly, setNotesOnly, savingNotes, cancelNotes, saveNotes } = notes;
  const showNotes = !!id && canControlCase(user, "train");
  const fileSession = useEditFileUploads({ caseId: id, editing, disabled: busy,
    onCancel: () => { cancel(); cancelNotes(); }, onClose: close, onError: setError });
  const { prettyEquipment, levels, viewData, headerData, changeRepairType } =
    equipment;
  const validation = useCaseValidation(
    data,
    levels,
    r.equipment,
    undefined,
    "train",
  );
  const [showError, setShowError] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const { tab, selectTab: setTab, visited, scrollRef, contentRef } = useCaseTabs(initialTab);
  const passportComposition = usePassportComposition(editing ? data.passport_id : null, () => {
    form.setData((current) => ({
      ...current,
      ...clearedInstanceFields(equipment.managedRoles),
      replacement_items: [],
      _passport_replacement_invalid: true,
      train: { ...current.train, passport_node_ids: [] },
    }));
    setTab("details");
  });
  return (
    <CaseFormWindow
      label={id ? "Поездной случай" : "Создание поездного случая"}
      overlays={
        <>
          <DeleteConfirmDialog {...fileSession.confirmation} />
          <CaseDeleteConfirmation
            show={showDeleteConfirm}
            deleting={busy}
            onCancel={() => setShowDeleteConfirm(false)}
            onConfirm={async () => {
              if (!(await form.remove())) setShowDeleteConfirm(false);
            }}
          />
          <CaseValidationToast
            train
            show={showError}
            onClose={() => setShowError(false)}
            validation={validation}
          />
          <ErrorToast
            show={!!error}
            onClose={() => setError("")}
            title="Ошибка"
            message={error}
          />
        </>
      }
    >
      <CaseHeader
        repairCase={viewData}
        displayId={id ? data.display_number || id : CASE_VIEW_LABELS.newCase}
        status={id ? getStatusConfig(viewData, businessDate, user.case_status_rules) : null}
        isEditing={editing}
        references={r}
        ownerError={showError && validation.isOwnerMissing}
        editData={headerData}
        onClose={fileSession.requestClose}
        currentUser={user}
        users={form.users}
        updateField={update}
      />
      <UnderlinedTabs activeTab={tab} className="flex gap-8 border-b border-gray-200 bg-gray-50 px-6 pt-2">
        {[
          ["details", SHARED_LABELS.general],
          ["warranty", SHARED_LABELS.warranty],
          ["movement", SHARED_LABELS.movement],
          ...(showNotes ? [["notes", CASE_VIEW_LABELS.notes]] : []),
        ].map(([key, label]) => (
          <TabButton
            key={key}
            active={tab === key}
            onClick={() => setTab(key)}
            label={label}
          />
        ))}
      </UnderlinedTabs>
      <div
        ref={scrollRef}
        data-case-scroll-area
        className="custom-scrollbar flex-1 overflow-y-auto bg-white p-6 [scrollbar-gutter:stable]"
      >
        <div ref={contentRef}>
          {id && pendingFiles.length > 0 && (
            <div className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950" role="status">
              Осталось прикрепить {pendingFiles.length} — {pendingFiles.map((file) => file.original_name || file.name).join(", ")}
              <button type="button" className="ml-3 font-semibold underline" disabled={busy} onClick={form.retryFiles}>
                Повторить загрузку
              </button>
            </div>
          )}
          <div hidden={tab !== "details"} className="space-y-3">
            <GeneralInfo
              title={BLOCK_TITLES.train_block}
              identityFields={
                <TrainIdentityFields
                  form={form}
                  references={r}
                  passport={query}
                  validation={validation}
                  showError={showError}
                />
              }
              isEditing={editing}
              currentData={data}
              repairCase={viewData}
              updateField={update}
              references={r}
              validation={validation}
              showError={showError}
            />
            <FaultyEquipmentBlock
              isEditing={editing}
              repairCase={viewData}
              editor={
                <TrainEquipmentEditor
                  form={form}
                  equipment={equipment}
                  validation={validation}
                  showError={showError}
                  references={r}
                />
              }
            />
            <RepairExecutionBlock
              isEditing={editing}
              currentData={editing ? data : viewData}
              updateField={update}
              references={r}
              allEquipment={prettyEquipment}
              validation={validation}
              showError={showError}
              equipmentAdapter={{
                isSelected: !!data.train.equipment_id,
                onRepairTypeChange: changeRepairType,
                replacement: (
                  <TrainReplacementEditor form={form} equipment={equipment} />
                ),
              }}
            />
            <CaseDocuments
              caseId={id || null}
              isEditing={editing}
              pendingFiles={pendingFiles}
              onFilesUploaded={fileSession.recordUploads}
              onAddFiles={addPendingFiles}
              onAddPendingLink={addPendingLink}
              onRemoveFile={removePendingFile}
            />
          </div>
          {tab === "warranty" && (
            <WarrantyWork
              showError={showError}
              train
              isEditing={editing}
              currentData={data}
              repairCase={data}
              references={r}
              caseId={id}
              onFilesUploaded={fileSession.recordUploads}
              updateWarrantyField={updateWarrantyField}
            />
          )}
          {tab === "movement" && (
            <TtnBlocks
              joinedHeader
              showError={showError}
              isEditing={editing}
              ttnData={data}
              references={r}
              caseId={id}
              onFilesUploaded={fileSession.recordUploads}
              updateField={updateWaybillField}
            />
          )}
          {showNotes && visited.has("notes") && (
            <div hidden={tab !== "notes"}>
              <CaseNotes
                caseId={id}
                active={tab === "notes"}
                initialTaskId={initialTaskId}
                editing={editing || notesOnly}
                editor={notes.fields}
                saving={busy || savingNotes}
              />
            </div>
          )}
        </div>
      </div>
      <PassportCompositionWarning {...passportComposition} />
      <CaseFormActions
        caseId={id}
        creating={!id}
        editing={editing || notesOnly}
        saving={(busy && editing) || savingNotes}
        loading={busy || fileSession.busy || passportComposition.changed}
        uploading={fileSession.busy}
        canEdit={data.can_edit}
        canEditNotes={showNotes}
        onCancel={notesOnly ? cancelNotes : fileSession.requestCancel}
        onSave={async () => {
          if (fileSession.busy || savingNotes || (editing && passportComposition.changed)) return;
          if (notesOnly) return saveNotes();
          if (validation.hasErrors) {
            setShowError(true);
          } else if (equipment.selectionError) {
            setShowError(true);
            setError(equipment.selectionError);
          } else if (equipment.replacementBlocked)
            setError("Дождитесь расчёта и проверьте установленный состав");
          else {
            const payload = showNotes ? notes.preparePayload() : {};
            if (!payload) return;
            if (await save(equipment, payload)) await notes.afterSave(payload);
          }
        }}
        onEdit={() => {
          if (data.can_edit) startEdit();
          else {
            setTab("notes");
            setNotesOnly(true);
          }
        }}
        onDelete={() => setShowDeleteConfirm(true)}
      />
    </CaseFormWindow>
  );
}
