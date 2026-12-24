import { SectionHeaderIcon } from "../components/Components";
import { message, Modal } from "antd";
import { MultiSelectField } from "../components/inputs/index.jsx";
import { SearchableSelect } from "../components/inputs/index.jsx";
import {
  ACTION_LABELS,
  FEEDBACK_LABELS,
  PROFILE_FIELDS_LABELS,
} from "../constants/labels";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, X, KeyRound, LoaderCircle, Save, Users } from "lucide-react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { AdminOrganization } from "../components/personalAccount/AdminOrganization";
import ShortUserName from "../components/common/ShortUserName";
import api from "../api/api";

const roles = {
  viewer: "Просмотр",
  manager: "Руководитель",
  editor: "Редактирование",
  superadmin: "Администратор",
};
const directionNames = {
  loco: "Локомотивы",
  train: "Электропоезда",
  both: "Локомотивы/Электропоезда",
};
const contactFields = [
  {
    field: "work_phone",
    label: PROFILE_FIELDS_LABELS.phone,
    type: "tel",
    maxLength: 50,
  },
  { field: "email", label: "E-mail", type: "email", maxLength: 254 },
];
const blank = {
  ...Object.fromEntries(contactFields.map(({ field }) => [field, ""])),
  position: "",
  department: "",
  organization_sector: null,
  create_department: false,
  login: "",
  full_name: "",
  role: "",
  direction: "",
  is_active: true,
  partner_ids: [],
  leave_edit_team: false,
  can_manage_equipment: false,
  restricted_access: false,
  allowed_rc_names: [],
};
/** Возвращает понятное сообщение об ошибке административного действия */
const errorText = (e) => {
  const d = e.response?.data?.detail;
  return typeof d === "string"
    ? d
    : Array.isArray(d)
      ? d.map((x) => x.msg).join("; ")
      : "Не удалось выполнить действие. Повторите попытку.";
};

/** Управляет пользователями и их взаимным доступом */
export default function AdminUsersPage() {
  const { user, login: refreshProfile } = useAuth();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [reset, setReset] = useState(false);
  const [teamSnapshot, setTeamSnapshot] = useState({});
  const usersQuery = useQuery({
    queryKey: ["admin-users"],
    queryFn: async () => (await api.get("/users/admin")).data,
    enabled: user?.role === "superadmin",
    staleTime: 0,
  });
  const departmentsQuery = useQuery({
    queryKey: ["admin-departments"],
    queryFn: async () => (await api.get("/users/admin/departments")).data,
    enabled: user?.role === "superadmin",
  });
  const users = usersQuery.data || [];
  if (user?.role !== "superadmin") return <Navigate to="/dashboard" replace />;
  /** Открывает форму создания или редактирования пользователя */
  const open = (u) => {
    setEditing(u || { id: null });
    setTeamSnapshot(
      Object.fromEntries(
        users.map(({ id, edit_team_id }) => [id, edit_team_id ?? null]),
      ),
    );
    setForm(
      u
        ? {
            login: u.login,
            position: u.position ?? "",
            department: u.department ?? "",
            organization_sector: u.organization_sector ?? null,
            create_department: false,
            full_name: u.full_name || "",
            ...Object.fromEntries(
              contactFields.map(({ field }) => [field, u[field] ?? ""]),
            ),
            role: u.role,
            direction: u.direction || "loco",
            is_active: u.is_active,
            can_manage_equipment: !!u.can_manage_equipment,
            partner_ids: [...u.partner_ids],
            leave_edit_team: false,
            restricted_access: u.restricted_access || false,
            allowed_rc_names: u.allowed_rc_names || [],
          }
        : { ...blank, partner_ids: [] },
    );
    setError("");
    setReset(false);
  };
  /** Обновляет список пользователей и текущие права */
  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    await queryClient.invalidateQueries({ queryKey: ["admin-departments"] });
    await queryClient.invalidateQueries({ queryKey: ["users"] });
    await refreshProfile();
  };
  const missingRequiredFields =
    !form.full_name.trim() || !form.login.trim() || !form.direction || !form.role;

  /** Сохраняет пользователя и взаимный доступ */
  const save = async (event) => {
    event.preventDefault();
    if (missingRequiredFields) return;
    setSaving(true);
    setError("");
    try {
      const payload = {
        ...form,
        login: form.login.trim(),
        full_name: form.full_name.trim(),
        expected_edit_team_id: editing.edit_team_id ?? null,
        expected_partner_team_ids: Object.fromEntries(
          form.partner_ids.map((id) => [id, teamSnapshot[id] ?? null]),
        ),
      };
      const response = editing.id
        ? await api.put(`/users/admin/${editing.id}`, payload)
        : await api.post("/users/admin", payload);
      setEditing(null);
      message.success(editing.id ? "Учетные данные обновлены" : "Пользователь создан");
      if (!editing.id && response.data.password) {
        Modal.info({
          title: "Временный пароль",
          content: <code>{response.data.password}</code>,
        });
      }
      await invalidate();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };
  /** Сбрасывает пароль и завершает предыдущие сессии */
  const resetPassword = async () => {
    setSaving(true);
    setError("");
    try {
      const { data } = await api.post(
        `/users/admin/${editing.id}/reset-password`,
      );
      setReset(false);
      setEditing(null);
      Modal.info({
        title: "Временный пароль",
        content: <><code>{data.password}</code><p>Предыдущие сессии завершены.</p></>,
      });
      await invalidate();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };
  const existingTeamId = editing?.edit_team_id ?? null;
  const isLocomotiveTeam = form.direction === "loco";
  const sectorOptions = Object.entries(departmentsQuery.data?.find(({ name }) => name === form.department)?.sector_names ?? {}).map(([id, name]) => ({ id, name }));
  const isDepartmentHead = editing?.id != null && departmentsQuery.data?.some(
    ({ name, head_id }) => name === form.department && head_id === editing.id,
  );
  const selectedTeamId =
    existingTeamId ??
    form.partner_ids.map((id) => teamSnapshot[id]).find((id) => id != null) ??
    null;
  const input =
    "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-black focus:border-indigo-500 focus:outline-none";
  return (
    <section className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto bg-slate-50 px-2 pb-6">
      <h1 className="ml-4.25 flex min-h-9.5 items-center gap-2 text-xl font-bold text-slate-900">
        <SectionHeaderIcon icon={Users} />
        Пользователи
      </h1>
      {usersQuery.isPending || departmentsQuery.isPending ? (
        <p role="status">{FEEDBACK_LABELS.loading}</p>
      ) : usersQuery.isError || departmentsQuery.isError ? (
        <div role="alert" className="text-red-700">
          {errorText(usersQuery.error ?? departmentsQuery.error)}{" "}
          <button type="button" className="underline" onClick={() => {
            void Promise.all([usersQuery.refetch(), departmentsQuery.refetch()]);
          }}>
            {ACTION_LABELS.retry}
          </button>
        </div>
      ) : (
        <AdminOrganization {...{ users, roles, directionNames, contactFields }}
          departments={departmentsQuery.data} onEdit={open}
          addButton={
            <button
              type="button"
              onClick={() => open(null)}
              className="flex items-center gap-2 rounded-lg bg-[#245BC5] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4CA8]"
            >
              <Plus size={16} />
              Добавить пользователя
            </button>
          } />
      )}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-user-title"
        >
          <form
            onSubmit={save}
            className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-xl bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 p-5">
              <h2 id="admin-user-title" className="text-lg font-bold">
                {editing.id
                  ? "Редактировать пользователя"
                  : "Добавить пользователя"}
              </h2>
              <button
                type="button"
                disabled={saving}
                onClick={() => setEditing(null)}
                aria-label={ACTION_LABELS.close}
              >
                <X size={20} />
              </button>
            </div>
            <div className="space-y-3 overflow-auto p-5">
              {error && (
                <p
                  role="alert"
                  className="rounded-lg bg-red-50 p-3 text-sm text-red-700"
                >
                  {error}
                </p>
              )}
              <label className="block space-y-1 text-sm font-semibold">
                Полное ФИО
                <input
                  required
                  maxLength={255}
                  value={form.full_name}
                  onChange={(e) =>
                    setForm({ ...form, full_name: e.target.value })
                  }
                  className={input}
                />
              </label>
              <label className="block space-y-1 text-sm font-semibold">
                {PROFILE_FIELDS_LABELS.login}
                <input
                  required
                  maxLength={50}
                  pattern="[A-Za-z0-9_.@-]+"
                  title="Латинские буквы, цифры и символы _ . @ -"
                  autoComplete="off"
                  value={form.login}
                  onChange={(e) => setForm({ ...form, login: e.target.value })}
                  className={input}
                />
              </label>
              <label className="block space-y-1 text-sm font-semibold">
                {PROFILE_FIELDS_LABELS.position}
                <input
                  maxLength={255}
                  value={form.position}
                  onChange={(e) =>
                    setForm({ ...form, position: e.target.value })
                  }
                  className={input}
                />
              </label>
              <SearchableSelect
                label={PROFILE_FIELDS_LABELS.department}
                labelClassName="text-sm font-semibold text-black"
                value={form.department}
                options={[
                  ...new Set([
                    ...(departmentsQuery.data ?? []).map(({ name }) => name),
                    ...(form.department ? [form.department] : []),
                  ]),
                ].map((name) => ({ id: name, name }))}
                placeholder="Не выбрано"
                isLoading={departmentsQuery.isPending}
                loadError={departmentsQuery.isError}
                loadErrorMessage="Не удалось загрузить подразделения"
                onRetry={departmentsQuery.refetch}
                onChange={(department) =>
                  setForm({
                    ...form,
                    department: department ?? "",
                    organization_sector: department === form.department ? form.organization_sector : null,
                    create_department:
                      department === form.department && form.create_department,
                  })
                }
                onCreate={(department) =>
                  setForm({
                    ...form,
                    department,
                    organization_sector: null,
                    create_department: true,
                  })
                }
                createMaxLength={255}
              />
              {sectorOptions.length > 0 && !isDepartmentHead && (
                <SearchableSelect
                  label="Сектор"
                  labelClassName="text-sm font-semibold text-black"
                  value={form.organization_sector ?? "auto"}
                  onChange={(value) => setForm({ ...form, organization_sector: value === "auto" ? null : value })}
                  searchable={false}
                  allowClear={false}
                  options={[
                    { id: "auto", name: "По правилам распределения" },
                    { id: "none", name: "Без сектора" },
                    ...sectorOptions,
                  ]}
                />
              )}
              <MultiSelectField
                label={PROFILE_FIELDS_LABELS.direction}
                placeholder="Не выбрано"
                selectedValues={
                  form.direction === "both" ||
                  form.role === "superadmin"
                    ? ["loco", "train"]
                    : form.direction ? [form.direction] : []
                }
                disabled={
                  form.role === "superadmin" ||
                  (existingTeamId != null && !form.leave_edit_team)
                }
                searchable={false}
                onChange={(values) => {
                  const direction =
                    values.length === 2 && form.role !== "viewer"
                      ? "both"
                      : values.at(-1) ?? "";
                  setForm({ ...form, direction, partner_ids: [] });
                }}
                options={(form.restricted_access
                  ? ["loco"]
                  : ["loco", "train"]
                ).map((id) => ({
                  id,
                  name: directionNames[id],
                }))}
              />
              <SearchableSelect
                label="Роль"
                labelClassName="text-sm font-semibold text-black"
                value={form.role}
                placeholder="Не выбрано"
                isDisabled={existingTeamId != null && !form.leave_edit_team}
                searchable={false}
                allowClear={false}
                onChange={(role) =>
                  setForm({
                    ...form,
                    role,
                    direction:
                      role === "superadmin"
                        ? "both"
                        : form.role === "superadmin" || (role === "viewer" && form.direction === "both")
                          ? ""
                          : form.direction,
                    restricted_access:
                      role === "viewer" && form.restricted_access,
                    allowed_rc_names:
                      role === "viewer" ? form.allowed_rc_names : [],
                    partner_ids: role === "editor" ? form.partner_ids : [],
                  })
                }
                options={Object.entries(roles).map(([id, name]) => ({
                  id,
                  name,
                }))}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                {contactFields.map(
                  ({ field, label, type = "text", maxLength }) => (
                    <label
                      key={field}
                      className="block space-y-1 text-sm font-semibold"
                    >
                      {label}
                      <input
                        type={type}
                        maxLength={maxLength}
                        value={form[field]}
                        onChange={(e) =>
                          setForm({ ...form, [field]: e.target.value })
                        }
                        className={input}
                      />
                    </label>
                  ),
                )}
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) =>
                    setForm({ ...form, is_active: e.target.checked })
                  }
                />
                Активный пользователь
              </label>
              <div className="space-y-3 rounded-lg border border-slate-200 p-3">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    disabled={form.role !== "viewer"}
                    checked={form.restricted_access}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        restricted_access: e.target.checked,
                        direction: e.target.checked ? "loco" : form.direction,
                        allowed_rc_names: e.target.checked
                          ? form.allowed_rc_names.length
                            ? form.allowed_rc_names
                            : ["13", "14", "15", "21"]
                          : [],
                      })
                    }
                  />
                  Ограниченный доступ (для роли «Просмотр»)
                </label>
                {form.role === "editor" && (
                  <label className="flex items-center gap-2 text-sm text-black">
                    <input
                      type="checkbox"
                      checked={!!form.can_manage_equipment}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          can_manage_equipment: e.target.checked,
                        })
                      }
                    />
                    Разрешить управление оборудованием своего раздела
                  </label>
                )}
                {form.restricted_access && (
                  <label className="block text-sm">
                    Разрешённые РЦ через запятую
                    <input
                      required
                      className={input}
                      value={form.allowed_rc_names.join(",")}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          allowed_rc_names: e.target.value.split(","),
                        })
                      }
                      placeholder="13,14,15,21"
                    />
                  </label>
                )}
              </div>
              <fieldset
                disabled={form.role !== "editor" || form.leave_edit_team}
                className="rounded-lg border border-slate-200 p-3 disabled:opacity-60"
              >
                <legend className="px-1 text-sm font-bold">
                  Взаимное редактирование случаев
                </legend>
                <p className="mb-2 text-xs text-slate-600">
                  {isLocomotiveTeam
                    ? "Выбранные сотрудники получат доступ ко всем случаям команды. Их личные случаи тоже станут общими. Задачи и личные отметки не передаются."
                    : "Выбранные пользователи смогут редактировать случаи друг друга."}{" "}
                  Администратору доступны все случаи.
                </p>
                <div className="max-h-44 space-y-2 overflow-auto">
                  {users
                    .filter(
                      (u) =>
                        u.id !== editing.id && u.direction === form.direction,
                    )
                    .map((u) => {
                      const teamId = teamSnapshot[u.id] ?? null;
                      const checked = form.partner_ids.includes(u.id);
                      const sameTeam =
                        isLocomotiveTeam &&
                        selectedTeamId != null &&
                        teamId === selectedTeamId;
                      const otherTeam =
                        isLocomotiveTeam &&
                        selectedTeamId != null &&
                        teamId != null &&
                        !sameTeam;
                      return (
                        <label
                          key={u.id}
                          className="flex items-center gap-2 text-sm"
                        >
                          <input
                            type="checkbox"
                            checked={checked || sameTeam}
                            className="m-0 shrink-0"
                            disabled={
                              (!checked &&
                                (u.role !== "editor" ||
                                  otherTeam ||
                                  (isLocomotiveTeam &&
                                    (sameTeam || !u.is_active)))) ||
                              (sameTeam && existingTeamId != null)
                            }
                            onChange={(e) =>
                              setForm({
                                ...form,
                                partner_ids: e.target.checked
                                  ? [...form.partner_ids, u.id]
                                  : form.partner_ids.filter(
                                      (id) => id !== u.id,
                                    ),
                              })
                            }
                          />
                          <span>
                            <ShortUserName name={u.full_name} userId={u.id} />{" "}
                            <span className="text-xs text-slate-500">
                              ({u.login}, {roles[u.role]}
                              {u.is_active ? "" : ", неактивен"}
                              {otherTeam ? ", в другой команде" : ""})
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  {!users.some(
                    (u) =>
                      u.id !== editing.id && u.direction === form.direction,
                  ) && (
                    <p className="text-sm text-slate-500">
                      Других пользователей этого направления пока нет
                    </p>
                  )}
                </div>
              </fieldset>
              {existingTeamId != null && (
                <div className="space-y-1">
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={form.leave_edit_team}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          leave_edit_team: e.target.checked,
                          partner_ids: e.target.checked
                            ? []
                            : [...editing.partner_ids],
                          direction: e.target.checked
                            ? form.direction
                            : editing.direction,
                          role: e.target.checked ? form.role : editing.role,
                        })
                      }
                    />
                    Отвязать этого сотрудника от команды
                  </label>
                  <p className="text-xs text-slate-600">
                    Случаи и сведения об их авторах и правках останутся у
                    команды. Чтобы добавить сотрудника в другую команду, сначала
                    сохраните отвязку.
                  </p>
                  {form.leave_edit_team &&
                    !users.some(
                      (u) =>
                        u.id !== editing.id &&
                        u.edit_team_id === existingTeamId &&
                        u.is_active,
                    ) && (
                      <p className="text-xs text-amber-800">
                        После отвязки в команде не останется действующих
                        редакторов. Её случаи смогут редактировать только
                        администраторы.
                      </p>
                    )}
                </div>
              )}
              {!editing.id && (
                <p className="rounded-lg bg-slate-50 p-3 text-sm">
                  Начальный пароль будет показан после создания. Пользователь
                  сможет изменить его в настройках личного кабинета.
                </p>
              )}
              {editing.id && (
                <div className="pt-1">
                  {reset ? (
                    <div className="space-y-2 rounded-lg bg-amber-50 p-3 text-sm">
                      <p>
                        Сбросить пароль на начальный из настроек приложения?
                        Действующие сессии пользователя будут завершены.
                        Несохранённые изменения этой формы не применятся.
                      </p>
                      <div className="flex gap-3">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={resetPassword}
                          className="font-bold text-red-700"
                        >
                          Подтвердить сброс
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => setReset(false)}
                        >
                          {ACTION_LABELS.cancel}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setReset(true)}
                      className="flex items-center gap-2 text-sm font-semibold text-red-700"
                    >
                      <KeyRound size={16} />
                      Сбросить пароль
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-3 border-t border-slate-200 p-4">
              <button
                type="button"
                disabled={saving}
                onClick={() => setEditing(null)}
                className="flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium"
              >
                <X className="size-4" aria-hidden="true" />
                {ACTION_LABELS.cancel}
              </button>
              <button
                type="submit"
                disabled={saving || reset || missingRequiredFields}
                className="flex items-center gap-2 rounded-lg bg-[#245BC5] px-4 py-2 text-sm font-medium text-white enabled:hover:bg-[#1D4CA8] disabled:opacity-60"
              >
                {saving ? (
                  <LoaderCircle
                    className="size-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Save className="size-4" aria-hidden="true" />
                )}
                {saving ? FEEDBACK_LABELS.saving : editing.id ? ACTION_LABELS.save : ACTION_LABELS.create}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
