import { useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import TaskCenter from "../components/personalAccount/TaskCenter";

export default function TasksPage() {
  const { user } = useAuth();
  const location = useLocation();
  const target = location.state?.taskNoticeTarget;

  return (
    <section className="tasks-page px-2 pb-6">
      <TaskCenter
        key={target ? location.key : user?.id}
        userId={user?.id}
        target={target}
      />
    </section>
  );
}
