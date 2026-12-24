import { CaseTaskFields } from "./CaseTaskFields";
import { useCaseTasks } from "../../hooks/api/useTasksApi";
import { useCallback, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";

export function CaseNotes({ caseId, active, initialTaskId, editing, saving, editor }) {
  const { user } = useAuth();
  const tasks = useCaseTasks(user?.id, caseId, active, { staleTime: 5_000 });
  const targetShown = useRef(false);
  const scrollToInitialTask = useCallback((element) => {
    if (!element || targetShown.current) return;
    targetShown.current = true;
    element.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, []);
  const [groupState, setGroupState] = useState(null);
  const taskGroups = groupState?.caseId === caseId ? groupState.groups : {};
  const updateTaskGroup = (group, patch) => setGroupState((previous) => {
    const groups = previous?.caseId === caseId ? previous.groups : {};
    return { caseId, groups: { ...groups, [group]: { ...groups[group], ...patch } } };
  });
  return (
    <div className="space-y-4">
      {["task", "reminder"].map((kind) => (
        <CaseTaskFields
          key={`${caseId}:${editing}:${kind}`}
          kind={kind}
          active={active}
          caseId={caseId}
          editing={editing}
          editor={editor}
          tasks={tasks}
          targetId={active ? initialTaskId : null}
          scrollToInitialTask={scrollToInitialTask}
          user={user}
          disabled={saving}
          taskGroups={taskGroups}
          updateTaskGroup={updateTaskGroup}
        />
      ))}
    </div>
  );
}
