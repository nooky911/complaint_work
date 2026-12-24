/** Разрешает запись в выбранном направлении; права на конкретный случай проверяются отдельно. */
export const canEditDirection = (user, direction = "loco") =>
  !!user && user.is_active !== false && !user.restricted_access &&
  (user.role === "superadmin" ||
    (user.role === "editor" && [direction, "both"].includes(user.direction)));

/** Проверяет право управления оборудованием выбранного направления */
export const canManageEquipment = (user, direction) =>
  !!user &&
  !user.restricted_access &&
  (user.role === "superadmin" ||
    (user.role === "editor" &&
      [direction, "both"].includes(user.direction) &&
      !!user.can_manage_equipment));

/** Проверяет возможность назначения ответственным в выбранном направлении */
export const canAssignCaseOwner = (user, direction) =>
  !!user &&
  user.is_active !== false &&
  ["editor", "superadmin"].includes(user.role) &&
  (user.role === "superadmin" || [direction, "both"].includes(user.direction || "loco"));

/** Согласует кнопки карточки локомотивного случая с командным доступом API. */
export const canEditLocoCase = (user, repairCase) =>
  !!user &&
  user.is_active !== false &&
  !user.restricted_access &&
  !!repairCase &&
  (user.role === "superadmin" ||
    (user.role === "editor" &&
      ["loco", "both"].includes(user.direction) &&
      (repairCase.edit_team_id != null
        ? repairCase.edit_team_id === user.edit_team_id
        : repairCase.user_id === user.id)));

/** Фильтр команды доступен только действующему редактору команды локомотивов. */
export const canFilterLocoTeamCases = (user) =>
  user?.role === "editor" &&
  ["loco", "both"].includes(user.direction) &&
  user.is_active !== false &&
  !user.restricted_access &&
  user.edit_team_id != null;

/** Выбирает список текущего раздела или стартовый раздел пользователя */
export const getHomeSection = (user, location) => {
  if (user?.restricted_access) return "/dashboard";
  const currentSection = getLocationSection(location);
  if (currentSection) return currentSection;
  if (["viewer", "manager"].includes(user?.role)) {
    try {
      const path = localStorage.getItem(`last-section:${user.id}`);
      if (["/train", "/dashboard"].includes(path)) return path;
    } catch {
      /* Хранилище браузера может быть недоступно */
    }
    return "/dashboard";
  }
  return user?.direction === "train" ? "/train" : "/dashboard";
};

/** Открывает список с фильтром по случаю, не открывая карточку */
export const getCaseListLink = ({ direction, caseId, number, newTab = false }) => {
  const pathname = direction === "train" ? "/train" : "/dashboard";
  if (newTab) {
    const params = new URLSearchParams({ caseId, caseNumber: number });
    return { to: { pathname, search: `?${params}` }, target: "_blank", rel: "noopener" };
  }
  return { to: pathname, state: { caseTarget: { caseId, number } } };
};

/** Читает ссылку на выбранный случай, открытую в новой вкладке */
export function getCaseTargetFromSearch(search) {
  const params = new URLSearchParams(search);
  const caseId = Number(params.get("caseId"));
  const number = params.get("caseNumber");
  if (Number.isSafeInteger(caseId) && caseId > 0 && number) return { caseId, number };
  return undefined;
}

/** Определяет список, к которому относится текущая страница */
const getLocationSection = (location) => {
  const path = location?.pathname;
  if (path === "/train" || path?.startsWith("/train/")) return "/train";
  if (["/dashboard", "/product-passports", "/equipment-management"].includes(path))
    return "/dashboard";
  if (["/omega-stock", "/profile", "/admin/users"].includes(path)) {
    const returnTo = location.state?.returnTo;
    if (["/train", "/dashboard"].includes(returnTo)) return returnTo;
  }
  return null;
};

/** Запоминает раздел просмотра отдельно для каждой учётной записи */
export const rememberViewerSection = (user, location) => {
  if (!["viewer", "manager"].includes(user?.role) || user.restricted_access) return;
  const path = getLocationSection(location);
  if (!path) return;
  try {
    localStorage.setItem(`last-section:${user.id}`, path);
  } catch {
    /* Хранилище браузера может быть недоступно */
  }
};
