import { CountBadge } from "../common/CountBadge";
import { useState } from "react";
import { Modal, message } from "antd";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BriefcaseBusiness, Building2, ChevronRight, Folder, FolderOpen, KeyRound, Mail, Pencil, Phone, Plus, Search, ArrowRightLeft, Settings2, ShieldCheck, UserRound, Users } from "lucide-react";
import api from "../../api/api";
import { ACTION_LABELS, PROFILE_FIELDS_LABELS, SEARCH_LABELS } from "../../constants/labels";
import { formatApiError, formatFullName } from "../../utils/formatters";
import { SearchableSelect } from "../inputs/index.jsx";
import { DirectionIcon } from "../Components";
import ShortUserName from "../common/ShortUserName";
import UserAvatar from "../common/UserAvatar";
import { useAuth } from "../../context/AuthContext";
import { useProfileThumbnail } from "../../hooks/api/useProfilePhoto";

function employeeSector(employee, department) {
  if (!department?.sector_names || employee.id === department.head_id) return null;
  if (employee.organization_sector != null) {
    return employee.organization_sector === "none" ? null : employee.organization_sector;
  }
  if (department.sector_kind === "claims") {
    if (["admin", "ZemlyankoDV"].includes(employee.login)) return "loco";
    if (employee.role !== "editor") return null;
  }
  return employee.direction === "both" ? null : employee.direction;
}

function folderKey(department, sector) {
  return JSON.stringify([department, sector]);
}

const normalize = (value) => String(value ?? "").toLocaleLowerCase("ru").replaceAll("ё", "е");

function departmentPath(name, departments) {
  const path = [];
  for (let department = departments.get(name); department; department = departments.get(department.parent_name)) {
    if (path.some((item) => item.name === department.name)) break;
    path.unshift(department);
  }
  return path;
}

function DepartmentEditor({ department, departments, members, onClose }) {
  const client = useQueryClient();
  const [parent, setParent] = useState(department.parent_name);
  const [head, setHead] = useState(department.head_id);
  const save = useMutation({
    mutationFn: () => api.put("/users/admin/departments", {
      name: department.name, parent_name: parent || null, head_id: head || null,
    }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["admin-departments"] });
      message.success("Структура подразделения обновлена");
      onClose();
    },
  });
  return (
    <Modal open title={department.name} onCancel={onClose} onOk={() => save.mutate()}
      okText={ACTION_LABELS.save} cancelText={ACTION_LABELS.cancel} confirmLoading={save.isPending}
      cancelButtonProps={{ disabled: save.isPending }} closable={!save.isPending}>
      <div className="space-y-3">
        <SearchableSelect label="Вышестоящее подразделение" value={parent} onChange={setParent}
          placeholder="Без вышестоящего подразделения" allowClear
          options={[...departments.values()]
            .filter(({ name }) => !departmentPath(name, departments).some((item) => item.name === department.name))
            .map(({ name }) => ({ id: name, name }))} />
        <SearchableSelect label="Руководитель" value={head} onChange={setHead}
          placeholder="Не выбрано" allowClear
          options={members.filter(({ is_active }) => is_active).map(({ id, full_name }) => ({ id, name: full_name }))} />
        {save.isError && <p role="alert" className="text-sm text-red-700">{formatApiError(save.error)}</p>}
      </div>
    </Modal>
  );
}

const sectionTitle = "mb-3 text-xs font-bold tracking-wide text-blue-800 uppercase";
const fieldIcon = "mt-0.5 size-4 shrink-0 text-slate-600";

function EmployeeCard({ employee, manager, partners, role, direction, onEdit }) {
  const { user } = useAuth();
  const photoUrl = api.getUri({ url: `/users/admin/${employee.id}/photo` });
  const photo = useProfileThumbnail(user?.id, employee.id, photoUrl);
  const inactive = !employee.is_active;

  return (
    <article className={`min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm ${inactive ? "text-slate-500 grayscale" : "text-slate-900"}`}>
      <header className="flex flex-wrap items-center gap-4 bg-[#16366c] px-5 py-5 text-white">
        <div className="relative grid size-16 shrink-0 place-items-center rounded-full bg-blue-100 text-blue-700 sm:size-20">
          <UserAvatar photo={photo.isError ? null : photo.data} iconSize={32} />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-bold wrap-anywhere sm:text-2xl">{employee.full_name}</h2>
          {employee.position && (
            <p className="mt-1 flex items-start gap-2 text-sm text-blue-50">
              <BriefcaseBusiness className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {employee.position}
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-white/15 px-2 py-1.5">
              <ShieldCheck className="size-4" aria-hidden="true" /> {role}
            </span>
            <span className={`inline-flex items-center gap-1.5 ${inactive ? "text-slate-200" : "text-green-200"}`}>
              <span className={`size-2 rounded-full ${inactive ? "bg-slate-300" : "bg-green-400"}`} aria-hidden="true" />
              {inactive ? "Неактивен" : "Активен"}
            </span>
          </div>
        </div>
        <button type="button" onClick={onEdit}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-white/40 bg-white/10 px-3 py-2 text-sm font-medium hover:bg-white/20">
          <Pencil className="size-4" aria-hidden="true" /> {ACTION_LABELS.edit}
        </button>
      </header>

      <div className="@container px-5 py-4">
        <div className="grid gap-4 @xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)] @xl:gap-0 @xl:divide-x @xl:divide-slate-200">
          <section className="min-w-0 @xl:pr-4">
            <h3 className={sectionTitle}>{PROFILE_FIELDS_LABELS.department}</h3>
            <div className="space-y-3 text-sm">
              {employee.department ? (
                <p className="inline-flex items-start gap-2 rounded-md bg-slate-100 px-2 py-1">
                  <Building2 className={fieldIcon} aria-hidden="true" />
                  <span className="wrap-anywhere">{employee.department}</span>
                </p>
              ) : <p className="text-slate-500">Без подразделения</p>}
              <div className="flex items-start gap-2">
                <UserRound className={fieldIcon} aria-hidden="true" />
                <div><p className="text-slate-500">Руководитель</p><p className="font-medium wrap-anywhere">{manager || "—"}</p></div>
              </div>
              {direction && (
                <p className="inline-flex items-start gap-2 rounded-md bg-slate-100 px-2 py-1">
                  <DirectionIcon direction={employee.direction} className={fieldIcon} /> {direction}
                </p>
              )}
            </div>
          </section>
          <section className="min-w-0 @xl:px-4">
            <h3 className={sectionTitle}>Учётная запись</h3>
            <dl className="space-y-3 text-sm">
              <div className="flex items-start gap-2">
                <KeyRound className={fieldIcon} aria-hidden="true" />
                <div className="min-w-0"><dt className="text-slate-500">{PROFILE_FIELDS_LABELS.login}</dt><dd className="font-semibold wrap-anywhere">{employee.login}</dd></div>
              </div>
              <div className="flex items-start gap-2">
                <Users className={fieldIcon} aria-hidden="true" />
                <div className="min-w-0"><dt className="text-slate-500">Взаимный доступ</dt>
                  <dd className="wrap-anywhere">{partners.length ? partners.join(", ") : "Не настроен"}</dd>
                </div>
              </div>
              {employee.restricted_access && (
                <div><dt className="text-slate-500">Ограниченный доступ</dt><dd>{employee.allowed_rc_names.join(", ") || "—"}</dd></div>
              )}
              {employee.can_manage_equipment && (
                <div><dt className="text-slate-500">Управление оборудованием</dt><dd>Разрешено</dd></div>
              )}
            </dl>
          </section>
          <section className="min-w-0 @xl:pl-4">
            <h3 className={sectionTitle}>Контакты</h3>
            <dl className="space-y-3 text-sm">
              <div className="flex items-start gap-2">
                <Phone className={fieldIcon} aria-hidden="true" /><dt className="sr-only">{PROFILE_FIELDS_LABELS.phone}</dt>
                <dd className="font-medium wrap-anywhere">{employee.work_phone || "—"}</dd>
              </div>
              <div className="flex items-start gap-2">
                <Mail className={fieldIcon} aria-hidden="true" /><dt className="sr-only">E-mail</dt>
                <dd className="font-medium wrap-anywhere">{employee.email || "—"}</dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
    </article>
  );
}

const organizationAction = "inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm font-medium text-blue-800 hover:bg-blue-50";

function OrganizationActionDialog({ action, departments, users, onClose, onRenamed }) {
  const client = useQueryClient();
  const rename = action.type === "rename";
  const add = action.type === "add";
  const [name, setName] = useState(action.name ?? "");
  const [employeeId, setEmployeeId] = useState(action.employee?.id ?? null);
  const [departmentName, setDepartmentName] = useState(add ? action.department : action.employee?.department ?? null);
  const currentSector = action.employee
    ? employeeSector(action.employee, departments.get(action.employee.department))
    : null;
  const [sector, setSector] = useState(add ? action.sector : currentSector);
  const department = departments.get(departmentName);
  const save = useMutation({
    mutationFn: () => rename
      ? api.patch("/users/admin/departments/name", {
          department: action.department, sector: action.sector, name: name.trim(),
        })
      : api.patch(`/users/admin/${employeeId}/organization`, {
          department: departmentName,
          organization_sector: sector ?? (department?.sector_names ? "none" : null),
        }),
    onSuccess: async () => {
      if (rename) onRenamed(action, name.trim());
      await Promise.all([
        client.invalidateQueries({ queryKey: ["admin-users"] }),
        client.invalidateQueries({ queryKey: ["admin-departments"] }),
        client.invalidateQueries({ queryKey: ["users"] }),
      ]);
      message.success(rename ? "Название обновлено" : "Сотрудник перемещён");
      onClose();
    },
  });
  const employeeOptions = users.filter((employee) => (
    employee.department !== action.department ||
    (action.sector && employeeSector(employee, departments.get(action.department)) !== action.sector)
  ));
  const sameLocation = action.employee && departmentName === action.employee.department && sector === currentSector;
  const cannotSave = rename ? !name.trim() : employeeId == null || !department || sameLocation;
  return (
    <Modal open
      title={rename ? "Переименовать" : add ? `Добавить сотрудника · ${action.name}` : `Переместить · ${action.employee.full_name}`}
      onCancel={() => { if (!save.isPending) onClose(); }}
      onOk={() => save.mutate()} okButtonProps={{ disabled: cannotSave }}
      okText={rename ? ACTION_LABELS.save : add ? "Добавить" : "Переместить"}
      cancelText={ACTION_LABELS.cancel} confirmLoading={save.isPending}>
      <div className="space-y-3">
        {rename ? (
          <label className="block space-y-1 text-sm font-medium">
            Название
            <input autoFocus maxLength={255} value={name} onChange={(event) => setName(event.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          </label>
        ) : add ? (
          <SearchableSelect label="Сотрудник" value={employeeId} onChange={setEmployeeId}
            placeholder="Выберите сотрудника"
            options={employeeOptions.map(({ id, full_name, login }) => ({ id, name: full_name, note: login }))} />
        ) : (
          <>
            <SearchableSelect label={PROFILE_FIELDS_LABELS.department} value={departmentName} allowClear={false}
              onChange={(value) => { setDepartmentName(value); setSector(null); }}
              options={[...departments.keys()].map((value) => ({ id: value, name: value }))} />
            {department?.sector_names && (
              <SearchableSelect label="Сектор" value={sector} onChange={setSector} placeholder="Без сектора"
                options={Object.entries(department.sector_names).map(([id, name]) => ({ id, name }))} />
            )}
          </>
        )}
        {save.isError && <p role="alert" className="text-sm text-red-700">{formatApiError(save.error)}</p>}
      </div>
    </Modal>
  );
}

export function AdminOrganization({ users, departments, roles, directionNames, contactFields, onEdit, addButton }) {
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState(new Set());
  const [searchCollapsed, setSearchCollapsed] = useState(new Set());
  const [selectedId, setSelectedId] = useState(null);
  const [selectedFolder, setSelectedFolder] = useState(null);
  const [action, setAction] = useState(null);
  const [editedDepartment, setEditedDepartment] = useState(null);
  const terms = normalize(search).trim().split(/\s+/).filter(Boolean);
  const searching = terms.length > 0;
  const byId = new Map(users.map((employee) => [employee.id, employee]));
  const byDepartment = new Map(departments.map((department) => [department.name, department]));
  const members = new Map();
  const children = new Map();
  for (const employee of users) {
    const key = byDepartment.has(employee.department) ? employee.department : null;
    if (!members.has(key)) members.set(key, []);
    members.get(key).push(employee);
  }
  for (const department of departments) {
    const parent = byDepartment.has(department.parent_name) ? department.parent_name : null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(department);
  }

  const partnerNames = (employee) => employee.partner_ids.map((id) => byId.get(id)?.full_name ?? `Пользователь ${id}`);
  const managerOf = (employee) => {
    const path = departmentPath(employee.department, byDepartment);
    return path.toReversed()
      .map(({ head_id }) => byId.get(head_id))
      .find((head) => head?.is_active && head.id !== employee.id);
  };
  const matches = (values) => {
    const text = normalize(values.join(" "));
    return terms.every((term) => text.includes(term));
  };
  const matchesEmployee = (employee) => matches([
    employee.full_name, formatFullName(employee.full_name), employee.login, employee.position,
    roles[employee.role], directionNames[employee.direction], employee.is_active ? "Активен" : "Неактивен",
    ...contactFields.map(({ field }) => employee[field]),
  ]);
  function branch(department) {
    const departmentMembers = (members.get(department.name) ?? []).filter(matchesEmployee);
    const people = departmentMembers.filter((employee) => !employeeSector(employee, department));
    const folders = (children.get(department.name) ?? []).map(branch).filter(Boolean);
    for (const [sector, name] of Object.entries(department.sector_names ?? {})) {
      const sectorMembers = departmentMembers.filter((employee) => employeeSector(employee, department) === sector);
      if (!searching || sectorMembers.length || matches([name])) {
        folders.push({ department, name, people: sectorMembers, folders: [], count: sectorMembers.length, sector });
      }
    }
    if (searching && !people.length && !folders.length && !matches([department.name])) return null;
    const head = byId.get(department.head_id);
    const count = people.length + folders.reduce((total, folder) => total + folder.count, 0);
    return { department, people, folders, head, count };
  }
  function toggle(name) {
    const setFolders = searching ? setSearchCollapsed : setExpanded;
    setFolders((previous) => {
      const next = new Set(previous);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }
  function revealDepartment(name, sector) {
    const path = departmentPath(name, byDepartment);
    setExpanded((previous) => new Set([...previous, ...path.map((item) => folderKey(item.name, null)), ...(sector ? [folderKey(name, sector)] : [])]));
    setSearch("");
  }
  function employeeRow(employee) {
    return (
      <li key={employee.id}>
        <button type="button" onClick={() => {
          setSelectedId(employee.id);
          setSelectedFolder(null);
          if (searching) {
            revealDepartment(employee.department, employeeSector(employee, byDepartment.get(employee.department)));
          }
        }}
          aria-pressed={employee.id === selectedId}
          className={`w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-100 ${employee.is_active ? "text-slate-900" : "text-slate-500"} ${employee.id === selectedId ? "bg-blue-50 ring-1 ring-inset ring-blue-200" : ""}`}>
          <span className="flex flex-wrap items-baseline gap-x-1.5">
            <ShortUserName name={employee.full_name} userId={employee.id}
              className={employee.is_active ? "" : "grayscale"} avatarClassName="size-4 text-slate-500" />
            {employee.position && <span className="text-xs text-slate-500 wrap-anywhere">({employee.position})</span>}
          </span>
        </button>
      </li>
    );
  }
  function folderRow({ department, name = department.name, people, folders, head, count, sector = null }) {
    const key = folderKey(department.name, sector);
    const open = searching ? !searchCollapsed.has(key) : expanded.has(key);
    const active = selectedFolder?.department === department.name && selectedFolder?.sector === sector;
    const Icon = open ? FolderOpen : Folder;
    return (
      <li key={key}>
        <div className={`flex items-start gap-1 rounded-lg ${active ? "bg-blue-50" : ""}`}>
          <button type="button" aria-expanded={open} aria-label={`${open ? "Свернуть" : "Раскрыть"} «${name}»`}
            onClick={() => toggle(key)} className="rounded-lg p-2 text-slate-500 hover:bg-blue-50">
            <ChevronRight className={`size-4 motion-safe:transition-transform ${open ? "rotate-90" : ""}`} aria-hidden="true" />
          </button>
          <button type="button" aria-pressed={active} onClick={() => {
            setSelectedId(null);
            setSelectedFolder({ department: department.name, sector });
            if (!open) toggle(key);
          }} className="flex min-w-0 flex-1 items-start gap-2 rounded-lg py-2 pr-2 text-left text-sm font-semibold text-slate-900 hover:bg-blue-50">
            <Icon className="mt-0.5 size-4 shrink-0 text-blue-700" aria-hidden="true" />
            <span className="min-w-0 flex-1 wrap-anywhere">{name}</span>
            <CountBadge count={count} neutral />
          </button>
          {!sector && (
            <button type="button" aria-label={`Настроить подразделение «${name}»`} title="Настроить подразделение"
              className="shrink-0 rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-blue-700"
              onClick={() => setEditedDepartment(name)}>
              <Settings2 className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
        {open && (
          <ul className="ml-4 space-y-0.5 border-l border-slate-200 pl-2">
            {people.toSorted((a, b) => Number(b.id === head?.id) - Number(a.id === head?.id))
              .map(employeeRow)}
            {folders.map(folderRow)}
          </ul>
        )}
      </li>
    );
  }

  const roots = (children.get(null) ?? []).map(branch).filter(Boolean);
  const unassigned = (members.get(null) ?? []).filter(matchesEmployee);
  const selected = byId.get(selectedId);
  const folderDepartment = byDepartment.get(selectedFolder?.department);
  const folderName = selectedFolder?.sector
    ? folderDepartment?.sector_names?.[selectedFolder.sector]
    : folderDepartment?.name;
  const folderMembers = folderDepartment ? users.filter((employee) =>
    selectedFolder.sector
      ? employee.department === folderDepartment.name && employeeSector(employee, folderDepartment) === selectedFolder.sector
      : departmentPath(employee.department, byDepartment).some(({ name }) => name === folderDepartment.name),
  ) : [];
  const department = byDepartment.get(editedDepartment);

  return (
    <>
      <div className="grid items-start gap-3 lg:grid-cols-[minmax(19rem,27rem)_minmax(0,1fr)] xl:grid-cols-[min(calc(23%+20.6175rem),calc(100%-38rem))_minmax(0,1fr)]">
        <label className="relative block w-full lg:col-start-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
          <input aria-label={SEARCH_LABELS.organization} placeholder={SEARCH_LABELS.organization} value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setSearchCollapsed(new Set());
            }}
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 outline-none focus:border-indigo-500" />
        </label>
        <div className="justify-self-end lg:col-start-2 lg:row-start-1 lg:self-center">{addButton}</div>
        <nav aria-label="Структура подразделений" className="rounded-xl border border-slate-200 bg-white p-2 shadow-sm lg:col-start-1">
          <ul className="space-y-0.5">{roots.map(folderRow)}</ul>
          {unassigned.length > 0 && (
            <div className="mt-2 border-t border-slate-100 pt-2">
              <h2 className="px-2 py-1 text-xs font-semibold text-slate-600">Без подразделения</h2>
              <ul>{unassigned.map(employeeRow)}</ul>
            </div>
          )}
          {!roots.length && !unassigned.length && (
            <p role="status" className="p-4 text-sm text-slate-600">{SEARCH_LABELS.empty}</p>
          )}
        </nav>

        <div className="min-w-0 lg:col-start-2 lg:row-start-2">
          {selected ? (
            <EmployeeCard employee={selected}
              manager={managerOf(selected)?.full_name} partners={partnerNames(selected)}
              role={roles[selected.role] ?? selected.role}
              direction={directionNames[selected.direction]}
              onEdit={() => onEdit(selected)} />
          ) : folderName ? (
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
                <h2 className="text-lg font-bold text-slate-900">{folderName}</h2>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={organizationAction}
                    onClick={() => setAction({ ...selectedFolder, name: folderName, type: "rename" })}>
                    <Pencil className="size-4" aria-hidden="true" /> Переименовать
                  </button>
                  <button type="button" className={organizationAction}
                    onClick={() => setAction({ ...selectedFolder, name: folderName, type: "add" })}>
                    <Plus className="size-4" aria-hidden="true" /> Добавить сотрудника
                  </button>
                </div>
              </header>
              {folderMembers.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-100 text-slate-700"><tr>
                      <th className="px-3 py-2">ФИО</th>
                      <th className="px-3 py-2">{PROFILE_FIELDS_LABELS.position}</th>
                      <th className="px-3 py-2">{PROFILE_FIELDS_LABELS.login}</th>
                      <th className="px-3 py-2"><span className="sr-only">Действия</span></th>
                    </tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {folderMembers.map((employee) => (
                        <tr key={employee.id} className={employee.is_active ? "" : "text-slate-500 grayscale"}>
                          <td className="px-3 py-2">
                            <button type="button" className="text-left font-medium hover:text-blue-800 hover:underline"
                              onClick={() => {
                                setSelectedId(employee.id);
                                setSelectedFolder(null);
                                revealDepartment(employee.department, employeeSector(employee, byDepartment.get(employee.department)));
                              }}>{employee.full_name}</button>
                          </td>
                          <td className="px-3 py-2">{employee.position || "—"}</td>
                          <td className="px-3 py-2">{employee.login}</td>
                          <td className="px-3 py-2">
                            <button type="button" className={organizationAction}
                              onClick={() => setAction({ type: "move", employee })}>
                              <ArrowRightLeft className="size-4" aria-hidden="true" /> Переместить
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="p-4 text-sm text-slate-600">Нет сотрудников</p>}
            </section>
          ) : (
            <p className="rounded-xl border border-slate-200 bg-white px-5 py-4 text-sm text-slate-600 shadow-sm">
              Выберите сотрудника в дереве подразделений.
            </p>
          )}
        </div>
      </div>
      {action && (
        <OrganizationActionDialog action={action} departments={byDepartment} users={users}
          onClose={() => setAction(null)}
          onRenamed={(source, name) => {
            if (source.sector) return;
            setSelectedFolder({ department: name, sector: null });
            setExpanded((previous) => {
              const next = new Set(previous);
              if (next.delete(folderKey(source.department, null))) next.add(folderKey(name, null));
              for (const sector of ["loco", "train"]) {
                if (next.delete(folderKey(source.department, sector))) next.add(folderKey(name, sector));
              }
              return next;
            });
          }} />
      )}
      {department && (
        <DepartmentEditor key={department.name} department={department} departments={byDepartment}
          members={members.get(department.name) ?? []} onClose={() => setEditedDepartment(null)} />
      )}
    </>
  );
}
