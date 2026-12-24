import { PROFILE_FIELDS_LABELS } from "../../constants/labels";
import { useRef, useState } from "react";
import { Camera, Pencil, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import UserAvatar from "../common/UserAvatar";
import { profilePhotoEndpoint, profilePhotoKey, useProfilePhoto } from "../../hooks/api/useProfilePhoto";
import api from "../../api/api";
import { useToast } from "../../hooks/useToast";
import { useDropdown } from "../../hooks/useDropdown";
import ProfilePhotoCrop from "./ProfilePhotoCrop";

const maxPhotoBytes = 5 * 1024 * 1024;

export default function ProfileAvatar({ userId, readOnly = false }) {
  const queryClient = useQueryClient();
  const { data: photo, isPending: photoLoading } = useProfilePhoto(readOnly ? null : userId);
  const photoKey = profilePhotoKey(userId);
  const inputRef = useRef(null);
  const cameraRef = useRef(null);
  const [removing, setRemoving] = useState(false);
  const [file, setFile] = useState(null);
  const { isOpen, containerRef, toggleDropdown, closeDropdown } = useDropdown();
  const { showError } = useToast();

  function selectPhoto(event) {
    const selected = event.target.files?.[0];
    event.target.value = "";
    if (!selected) return;

    if (selected.size > maxPhotoBytes) {
      showError(PROFILE_FIELDS_LABELS.photo, "Фото превышает размер 5 МБ");
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(selected.type)) {
      showError(PROFILE_FIELDS_LABELS.photo, "Выберите фото в формате JPEG, PNG или WebP");
      return;
    }
    setFile(selected);
  }

  function closeCrop() {
    setFile(null);
    cameraRef.current?.focus();
  }

  async function savePhoto(photo) {
    const form = new FormData();
    form.append("file", photo, "avatar.png");
    await api.put(profilePhotoEndpoint, form);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: photoKey }),
      queryClient.invalidateQueries({ queryKey: ["profile-thumbnail", userId, userId] }),
    ]);
    closeCrop();
  }

  async function deletePhoto() {
    closeDropdown();
    setRemoving(true);
    try {
      await api.delete(profilePhotoEndpoint);
      await queryClient.cancelQueries({ queryKey: photoKey });
      queryClient.setQueryData(photoKey, null);
      await queryClient.invalidateQueries({ queryKey: ["profile-thumbnail", userId, userId] });
    } catch (error) {
      const detail = error.response?.data?.detail;
      showError(PROFILE_FIELDS_LABELS.photo, typeof detail === "string" ? detail : "Не удалось удалить фото");
    } finally {
      setRemoving(false);
      cameraRef.current?.focus();
    }
  }

  return (
    <div className="flex w-[3.189rem] shrink-0 items-center sm:w-[8.505rem]">
      <div
        ref={containerRef}
        onKeyDown={(event) => {
          if (event.key === "Escape" && isOpen) {
            closeDropdown();
            cameraRef.current?.focus();
          }
        }}
        className="relative flex aspect-square w-full items-center justify-center rounded-full bg-blue-100 text-blue-600 ring-1 ring-slate-200 ring-offset-4 ring-offset-white"
      >
        <UserAvatar photo={photo} iconSize={34} />
        <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={selectPhoto} hidden />
        {!readOnly && <button
          ref={cameraRef}
          type="button"
          aria-label="Действия с фото профиля"
          aria-expanded={isOpen}
          disabled={removing || photoLoading}
          onClick={toggleDropdown}
          className="absolute right-0 bottom-0 rounded-full bg-white p-2 text-slate-800 shadow-sm hover:bg-slate-50 disabled:opacity-60"
        >
          <Camera size={15} aria-hidden="true" />
        </button>}
        {isOpen && (
          <div className="absolute top-full left-0 z-20 mt-1 w-max rounded-md border border-gray-100 bg-white py-1 shadow-lg">
            <button type="button" className="flex w-full items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-100" onClick={() => {
              closeDropdown();
              cameraRef.current?.focus();
              inputRef.current?.click();
            }}>
              <Pencil size={14} aria-hidden="true" />
              {photo ? "Изменить фото" : "Добавить фото"}
            </button>
            {photo && (
              <button type="button" onClick={deletePhoto} className="flex w-full items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-red-50">
                <Trash2 size={14} aria-hidden="true" />
                Удалить фото
              </button>
            )}
          </div>
        )}
      </div>
      {file && <ProfilePhotoCrop file={file} onCancel={closeCrop} onSave={savePhoto} />}
    </div>
  );
}
