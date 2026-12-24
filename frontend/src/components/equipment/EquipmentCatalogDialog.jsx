import { DeleteConfirmDialog } from "../common/DeleteConfirmDialog";
import { useState } from "react";
import { Pencil, Trash2, X } from "lucide-react";
import { ACTION_LABELS, SHARED_LABELS } from "../../constants/labels";
import api from "../../api/api";
import {
  EQUIPMENT_NAME_SPACE_ERROR,
  hasEquipmentNameSpaces,
} from "../../utils/validators";

/** Добавляет оборудование и управляет записями справочников. */
export function EquipmentCatalogDialog({
  dialog, setDialog, base, references, canDelete, busy, error, run,
  onEquipmentCreated, clearError, button, input,
}) {
  const [newName, setNewName] = useState("");
  const [referenceSearch, setReferenceSearch] = useState("");
  const referenceKind = dialog.kind;

  function confirmReferenceDeletion(ref) {
    setDialog({ ...dialog, deleting: ref });
    setNewName("");
    setReferenceSearch("");
    clearError();
  }

  return (
    <div className="fixed inset-0 z-120 flex items-center justify-center bg-slate-900/40 p-5">
      <div className="max-h-[85vh] w-full max-w-2xl overflow-auto rounded-xl bg-white p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">
            {dialog.equipment
              ? "Добавить оборудование"
              : referenceKind === "suppliers"
                ? "Поставщики"
                : SHARED_LABELS.defects}
          </h2>
          <button disabled={busy} onClick={() => setDialog(null)}>
            <X />
          </button>
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              if (dialog.equipment) {
                const response = await api.post(`${base}/equipment`, {
                  name: newName,
                  parent_id: dialog.parent,
                });
                onEquipmentCreated(response.data.id, newName, dialog.parent);
                setDialog(null);
              } else {
                const response = await api.post(
                  `${base}/${referenceKind}`,
                  { name: newName },
                );
                if (dialog.attachTo) {
                  await api.put(
                    `${base}/equipment/${dialog.attachTo}/malfunctions/${response.data.id}`,
                  );
                  setDialog(null);
                }
              }
              setNewName("");
            });
          }}
        >
          <input
            required
            className={input}
            placeholder="Название новой записи"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <button
            className={`${button}`}
            disabled={
              busy ||
              (!!dialog.equipment && hasEquipmentNameSpaces(newName))
            }
          >
            Добавить
          </button>
        </form>
        {dialog.equipment && hasEquipmentNameSpaces(newName) && (
          <p role="alert" className="mt-2 text-sm text-red-600">
            {EQUIPMENT_NAME_SPACE_ERROR}
          </p>
        )}
        {!dialog.equipment && (
          <>
            <input
              className={`${input} mt-4`}
              placeholder="Поиск в справочнике"
              value={referenceSearch}
              onChange={(e) => setReferenceSearch(e.target.value)}
            />
            <div className="mt-3 space-y-2">
              {references
                .filter((ref) =>
                  ref.name
                    .toLowerCase()
                    .includes(referenceSearch.toLowerCase()),
                )
                .map((ref) => (
                  <ReferenceRow
                    key={ref.id}
                    item={ref}
                    button={button}
                    input={input}
                    busy={busy}
                    canDelete={canDelete}
                    onSave={(name) =>
                      run(() =>
                        api.put(`${base}/${referenceKind}/${ref.id}`, {
                          name,
                        }),
                      )
                    }
                    onDelete={() =>
                      confirmReferenceDeletion(ref)
                    }
                  />
                ))}
            </div>
          </>
        )}
        <DeleteConfirmDialog
          show={!!dialog.deleting}
          fileName={dialog.deleting?.name}
          title="Удалить запись из общего справочника?"
          cancelLabel={ACTION_LABELS.cancel}
          isDeleting={busy}
          error={error && <EquipmentCatalogError error={error} />}
          onConfirm={() => run(async () => {
            await api.delete(`${base}/${referenceKind}/${dialog.deleting.id}`);
            setDialog({ ...dialog, deleting: null });
          })}
          onCancel={() => setDialog({ ...dialog, deleting: null })}
        />
        {error && !dialog.deleting && <EquipmentCatalogError error={error} />}
      </div>
    </div>
  );
}

/** Редактирует имя справочной записи и предлагает подтверждение удаления */
function ReferenceRow({ item, busy, canDelete, onSave, onDelete, button, input }) {
  const [editing, setEditing] = useState(false),
    [name, setName] = useState(item.name);
  return (
    <div className="flex items-center gap-2 rounded-lg border border-gray-200 p-2">
      {editing ? (
        <>
          <input
            className={input}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button
            className={button}
            disabled={busy || !name.trim()}
            onClick={() => onSave(name)}
          >
            {ACTION_LABELS.save}
          </button>
          <button onClick={() => setEditing(false)}>
            <X size={16} />
          </button>
        </>
      ) : (
        <>
          <span className="flex-1 text-sm">{item.name}</span>
          <button
            title="Переименовать"
            onClick={() => {
              setName(item.name);
              setEditing(true);
            }}
          >
            <Pencil size={16} />
          </button>
          {canDelete && (
            <button
              title="Удалить из справочника"
              disabled={busy}
              onClick={onDelete}
            >
              <Trash2 size={16} className="text-red-600" />
            </button>
          )}
        </>
      )}
    </div>
  );
}

/** Показывает причину отказа и различимые номера случаев двух направлений */
export function EquipmentCatalogError({ error }) {
  return (
    <div
      role="alert"
      className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
    >
      <p>{error.message}</p>
      {error.cases?.length > 0 && (
        <ul className="mt-2 max-h-48 overflow-auto">
          {error.cases.map((item) => (
            <li key={`${item.direction}-${item.number}`}>
              {item.direction === "train" ? "Электропоезда" : "Локомотивы"} —
              случай №{item.number}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
