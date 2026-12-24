import { DeleteConfirmDialog } from "../common/DeleteConfirmDialog";

/** Подтверждает удаление случая одинаково для обоих направлений */
export function CaseDeleteConfirmation({ show, deleting, onCancel, onConfirm }) {
  return (
    <DeleteConfirmDialog
      show={show}
      fileName={null}
      title="Вы точно хотите удалить случай?"
      message="Все данные удалятся без возможности восстановления."
      isDeleting={deleting}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}
