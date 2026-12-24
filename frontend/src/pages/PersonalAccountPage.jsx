import { useState } from "react";
import { DirectionIcon, SectionHeaderIcon } from "../components/Components";
import { SearchableSelect } from "../components/inputs/index.jsx";
import { formatFullName } from "../utils/formatters";
import {
  CASE_VIEW_LABELS,
  SEARCH_LABELS,
  NAVIGATION_LABELS,
  PROFILE_FIELDS_LABELS,
} from "../constants/labels";
import { Link, useLocation } from "react-router-dom";
import { getHomeSection } from "../utils/userSections";
import { useCaseEvents } from "../hooks/api/useCaseEvents";
import { useCaseControl } from "../hooks/api/useCaseControl";
import { useQuery } from "@tanstack/react-query";
import {
  Phone,
  Mail,
  Building2,
  Briefcase,
  KeyRound,
  Settings,
  UserRound,
} from "lucide-react";
import { useDropdown } from "../hooks/useDropdown";
import { useAuth } from "../context/AuthContext";
import ReminderDialog from "../components/personalAccount/ReminderDialog";
import ShortUserName from "../components/common/ShortUserName";
import { sharedEditorPhotoUrl } from "../hooks/api/useProfilePhoto";
import ProfileAvatar from "../components/personalAccount/ProfileAvatar";
import { caseStats } from "../constants/personalAccountPreview";

import api from "../api/api";

const profileFieldRows = [
  [
    {
      label: PROFILE_FIELDS_LABELS.position,
      field: "position",
      icon: Briefcase,
    },
  ],
  [
    {
      label: PROFILE_FIELDS_LABELS.department,
      field: "department",
      icon: Building2,
    },
  ],
  [
    {
      label: PROFILE_FIELDS_LABELS.direction,
      field: "direction",
    },
  ],
  [
    { label: PROFILE_FIELDS_LABELS.phone, field: "work_phone", icon: Phone },
    { label: "E-mail", field: "email", icon: Mail },
  ],
];

const directionNames = {
  loco: "Локомотивы",
  train: "Электропоезда",
  both: "Локомотивы и электропоезда",
};

export default function PersonalAccountPage({ onChangePassword }) {
  const { isOpen, containerRef, toggleDropdown, closeDropdown } = useDropdown();
  const { user } = useAuth();
  const location = useLocation();
  const supervises = ["superadmin", "manager"].includes(user?.role);
  const seesBothDirections = user?.role === "superadmin" || user?.direction === "both";
  const directions = seesBothDirections ? ["loco", "train"] : [user?.direction === "train" ? "train" : "loco"];
  const defaultDirection = directions[0];
  const storageKey = `profile-stats-direction:${user?.id}`;
  const [applied, setApplied] = useState(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      return { direction: directions.includes(saved) ? saved : defaultDirection, owner: "" };
    } catch {
      return { direction: defaultDirection, owner: "" };
    }
  });
  const [draft, setDraft] = useState(applied);
  const direction = supervises
    ? directions.includes(applied.direction) ? applied.direction : defaultDirection
    : getHomeSection(user, location) === "/train" ? "train" : "loco";
  const listPath = direction === "train" ? "/train" : "/dashboard";
  useCaseEvents(
    "loco",
    seesBothDirections || user?.direction !== "train" ? user?.id : null,
  );
  useCaseEvents(
    "train",
    seesBothDirections || user?.direction === "train" ? user?.id : null,
  );
  const { data: controlledIds, isError: controlError } =
    useCaseControl(direction);
  const { data: employees = [] } = useQuery({
    queryKey: ["profile-stats-employees", user?.id, draft.direction],
    enabled: supervises,
    queryFn: async ({ signal }) =>
      (
        await api.get("/users/me/case-stats/employees", {
          signal,
          params: { direction: draft.direction },
        })
      ).data,
  });
  const employeeNames = new Map(
    employees.map(({ id, name }) => [id, formatFullName(name)]),
  );
  const ownerOptions = [
    { id: "", name: SEARCH_LABELS.all },
    ...employees.map((employee) => {
      const partners = employee.partner_ids
        .map((id) => employeeNames.get(id))
        .filter(Boolean);
      return {
        id: employee.id,
        name: employeeNames.get(employee.id),
        note: partners.length
          ? `(совместно с ${partners.join(", ")})`
          : undefined,
      };
    }),
  ];
  const apply = (filters) => {
    setApplied(filters);
    try {
      localStorage.setItem(storageKey, filters.direction);
    } catch {
      // Настройка продолжает действовать до закрытия страницы.
    }
  };
  const reset = () => {
    const defaults = { direction: defaultDirection, owner: "" };
    setDraft(defaults);
    apply(defaults);
  };
  const { data: stats, isError } = useQuery({
    queryKey: [
      "profile-case-stats",
      user?.id,
      direction,
      supervises ? applied.owner : null,
    ],
    enabled: user?.id != null && !user.restricted_access,
    queryFn: async ({ signal }) =>
      (
        await api.get("/users/me/case-stats", {
          signal,
          params: {
            direction,
            owner_id:
              supervises && applied.owner !== "" ? applied.owner : undefined,
          },
        })
      ).data,
    refetchOnMount: "always",
    refetchInterval: 60_000,
  });
  const sharedNames =
    direction === "loco" &&
    !user?.restricted_access &&
    user?.edit_team_id != null
      ? (user.partner_names ?? [])
      : [];
  const values = {
    ...stats,
    controlled: supervises ? stats?.controlled : controlledIds?.length,
  };

  return (
    <section className="min-h-0 flex-1 overflow-auto px-2 pb-6">
      <h1 className="mr-auto mb-3 ml-6.25 flex items-center gap-2 text-xl font-bold text-slate-900">
        <SectionHeaderIcon icon={UserRound} compact />
        {NAVIGATION_LABELS.profile}
      </h1>
      <div className="grid items-center gap-4 rounded-xl border border-gray-200 bg-white px-4 py-3 text-slate-900 shadow-sm sm:px-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:gap-0">
        <div className="flex items-center gap-4 sm:gap-6 xl:pr-5">
          <ProfileAvatar
            key={user?.id}
            userId={user?.id}
            readOnly={user?.restricted_access}
          />

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[19px] leading-tight font-bold sm:text-[22px]">
                {user?.full_name?.trim() || "—"}
              </h2>
              <div
                ref={containerRef}
                className="relative"
                onKeyDown={(event) => {
                  if (event.key === "Escape" && isOpen) {
                    closeDropdown();
                    containerRef.current.querySelector("button").focus();
                  }
                }}
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-label="Настройки"
                  title="Настройки"
                  onClick={toggleDropdown}
                  className="inline-flex size-8 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600"
                >
                  <Settings
                    size={22}
                    className="rotate-30"
                    aria-hidden="true"
                  />
                </button>
                {isOpen && (
                  <div className="absolute top-full left-0 z-10 mt-1 w-max rounded-md border border-gray-100 bg-white py-1 shadow-lg">
                    <button
                      type="button"
                      onClick={() => {
                        closeDropdown();
                        onChangePassword();
                      }}
                      className="flex w-full items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                    >
                      <KeyRound size={14} aria-hidden="true" />
                      Сменить пароль
                    </button>
                  </div>
                )}
              </div>
            </div>
            <dl className="mt-2 space-y-3 text-sm leading-5">
              {profileFieldRows.map((fields) => (
                <div
                  key={fields[0].field}
                  className="flex flex-wrap gap-x-5 gap-y-2"
                >
                  {fields.map(({ label, field, icon }) => {
                    const isDirection = field === "direction";
                    const Icon = icon;
                    const value =
                      field === "direction"
                        ? directionNames[user?.direction]
                        : user?.[field]?.trim();
                    if (!value) return null;
                    const positionParts =
                      field === "position"
                        ? value.split(/\s+(?=по\s)/iu, 1)
                        : null;
                    const positionTitle = positionParts?.[0];
                    const positionScope = positionTitle
                      ? value.slice(positionTitle.length).trimStart()
                      : "";
                    return (
                      <div
                        key={field}
                        className={`flex min-w-0 items-center gap-1.5 ${["position", "department", "direction"].includes(field) ? "rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5" : ""}`}
                      >
                        <dt className="sr-only">{label}</dt>
                        {isDirection ? (
                          <DirectionIcon direction={user?.direction} className="shrink-0 text-slate-800" />
                        ) : (
                          <Icon
                            size={14}
                            className="shrink-0 text-slate-800"
                            aria-hidden="true"
                          />
                        )}
                        <dd
                          className={`min-w-0 font-medium wrap-break-word text-slate-800 ${field === "position" ? "leading-[1.15]" : ""}`}
                        >
                          {positionScope ? (
                            <>
                              <span className="inline-block max-w-full">
                                {positionTitle}
                              </span>{" "}
                              <span className="inline-block max-w-full">
                                {positionScope}
                              </span>
                            </>
                          ) : (
                            value
                          )}
                        </dd>
                      </div>
                    );
                  })}
                </div>
              ))}
            </dl>
          </div>
        </div>

        <div className="ml-auto flex w-full max-w-150 min-w-0 flex-col justify-center gap-2 border-t border-slate-200 pt-4 xl:ml-0 xl:w-full xl:max-w-none xl:self-stretch xl:border-t-0 xl:border-l xl:pt-0 xl:pl-5">
          {supervises && (
            <form
              className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_auto_auto]"
              onSubmit={(event) => {
                event.preventDefault();
                apply(draft);
              }}
            >
              <SearchableSelect
                label={PROFILE_FIELDS_LABELS.direction}
                value={draft.direction}
                isDisabled={directions.length === 1}
                onChange={(direction) => setDraft({ direction, owner: "" })}
                options={directions.map((id) => ({
                  id,
                  name: directionNames[id],
                }))}
                searchable={false}
                allowClear={false}
              />
              <SearchableSelect
                label={CASE_VIEW_LABELS.responsible}
                menuWidthClassName="right-0 w-max min-w-full max-w-[calc(100vw-2rem)] sm:w-[23rem]"
                value={draft.owner}
                placeholder={SEARCH_LABELS.all}
                onChange={(owner) =>
                  setDraft((current) => ({ ...current, owner }))
                }
                options={ownerOptions}
                allowClear={false}
              />
              <button
                type="submit"
                className="rounded-lg bg-[#245BC5] px-3 py-2 text-sm font-medium text-white"
              >
                Применить
              </button>
              <button
                type="button"
                onClick={reset}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium"
              >
                Сбросить
              </button>
            </form>
          )}
          <div className="relative grid w-full grid-cols-2 gap-[0.6rem] sm:grid-cols-3 xl:grid-cols-6">
            {caseStats
              .filter(
                ({ field }) =>
                  !user?.restricted_access || field === "controlled",
              )
              .map(({ title, total, field, icon: Icon, color }) => {
                const responsibility = supervises
                  ? stats?.scope
                    ? {
                        profile_owners: stats.scope.owners,
                        profile_teams: stats.scope.teams,
                      }
                    : {}
                  : direction === "loco"
                    ? { my_responsibility: true }
                    : { user_id: [user.id] };
                const statuses = stats?.statuses_by_group?.[field];
                const usesStatus =
                  !total && field !== "controlled" && field !== "overdue";
                const tileFilters =
                  field === "controlled"
                    ? {
                        ...(supervises ? responsibility : {}),
                        on_control: true,
                      }
                    : {
                        ...responsibility,
                        ...(field === "overdue" && { case_stat: "overdue" }),
                        ...(usesStatus && { status: statuses }),
                      };
                const unavailable =
                  (supervises && !stats) || (usesStatus && !statuses?.length);
                const change = stats?.changes?.[field] ?? 0;
                return (
                  <Link
                    key={field}
                    to={listPath}
                    aria-disabled={unavailable || undefined}
                    onClick={
                      unavailable
                        ? (event) => event.preventDefault()
                        : undefined
                    }
                    state={{ profileFilters: tileFilters }}
                    className={`grid min-w-0 grid-rows-[auto_1fr_auto] items-start gap-y-1.5 rounded-lg border border-current/15 px-3 py-3 transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-indigo-600 active:translate-y-px ${color}`}
                  >
                    <Icon size={20} aria-hidden="true" />
                    <span className="min-w-0 text-sm leading-tight font-medium wrap-break-word text-slate-700">
                      {title}
                    </span>
                    <span className="text-[28px] leading-none font-bold text-slate-950">
                      {values[field] ?? "—"}
                      {total &&
                        values[field] != null &&
                        sharedNames.length > 0 && (
                          <sup className="relative -top-[1em] -left-0.5 ml-0.5 align-baseline text-sm text-black">
                            *
                          </sup>
                        )}
                      {change !== 0 && (
                        <span className="ml-1.5 rounded-full bg-red-100 px-1.5 py-0.5 align-middle text-xs font-semibold text-red-700">
                          {change > 0 ? "+" : "−"}
                          {Math.abs(change)}
                        </span>
                      )}
                    </span>
                  </Link>
                );
              })}
          </div>
          {sharedNames.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
              <span>
                <span className="font-bold text-black">*</span> Совместно с:
              </span>
              {sharedNames.map((name, index) => {
                const personId = user.partner_ids?.[index];
                return (
                  <ShortUserName
                    key={personId ?? index}
                    name={name}
                    userId={personId}
                    photoUrl={sharedEditorPhotoUrl(personId)}
                    className="rounded-full border border-slate-200 bg-white px-2 py-0.5"
                  />
                );
              })}
            </div>
          )}
          {(isError || controlError) && (
            <p role="alert" className="text-xs text-red-600">
              Не удалось загрузить счётчики
            </p>
          )}
        </div>
      </div>
      <ReminderDialog key={user?.id} userId={user?.id} />
    </section>
  );
}
