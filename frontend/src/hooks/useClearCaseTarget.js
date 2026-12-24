import { useLocation, useNavigate } from "react-router-dom";

import { getCaseTargetFromSearch } from "../utils/userSections";

export function useClearCaseTarget() {
  const { pathname, search, hash, key, state } = useLocation();
  const navigate = useNavigate();

  return () => {
    const urlTarget = getCaseTargetFromSearch(search);
    if (!urlTarget && !state?.caseTarget && !state?.taskTarget && !state?.profileFilters) return;
    const nextState = { ...state };
    if (nextState.caseTarget || nextState.taskTarget) nextState.caseListKey ??= key;
    delete nextState.caseTarget;
    delete nextState.taskTarget;
    delete nextState.profileFilters;
    const params = new URLSearchParams(search);
    if (urlTarget) {
      params.delete("caseId");
      params.delete("caseNumber");
    }
    navigate({ pathname, search: urlTarget ? params.toString() : search, hash }, {
      replace: true,
      preventScrollReset: true,
      state: nextState,
    });
  };
}
