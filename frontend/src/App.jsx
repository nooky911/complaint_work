import { lazy, Suspense, useState, useEffect } from "react";
import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
  useLocation,
} from "react-router-dom";

import { getHomeSection, rememberViewerSection } from "./utils/userSections";
import { useAuth } from "./context/AuthContext";
import Header from "./components/Layout/Header";
import ChangePasswordModal from "./components/Modals/ChangePasswordModal";

const TrainDashboard = lazy(() => import("./train/pages/TrainDashboard"));
const LoginPage = lazy(() => import("./pages/LoginPage"));
const loadLocoDashboard = () => import("./loco/pages/LocoDashboard");
const LocoDashboard = lazy(loadLocoDashboard);

if (/^\/dashboard\/?$/i.test(window.location.pathname)) {
  // Загружаем код экрана параллельно с проверкой сессии
  void loadLocoDashboard().catch(() => {
    // Если ранняя загрузка не удалась, React запросит модуль при открытии маршрута
  });
}
const EquipmentManagementPage = lazy(
  () => import("./pages/EquipmentManagementPage.jsx"),
);
const ProductPassportsPage = lazy(() => import("./pages/ProductPassportsPage"));
const OmegaStockPage = lazy(() => import("./pages/OmegaStockPage"));
const AdminUsersPage = lazy(() => import("./pages/AdminUsersPage"));
const TasksPage = lazy(() => import("./pages/TasksPage"));
const PersonalAccountPage = lazy(() => import("./pages/PersonalAccountPage"));

/** Запоминает открытый раздел просмотра без привязки роли к группе */
function ViewerSectionMemory({ user }) {
  const location = useLocation();
  useEffect(() => rememberViewerSection(user, location), [user, location]);
  return null;
}

function CaseListRoute({ Dashboard }) {
  const { key, state } = useLocation();
  return <Dashboard key={state?.caseListKey ?? (state?.caseTarget || state?.taskTarget ? key : "list")} />;
}

export default function App() {
  const { isAuth, loading, user, logout, logoutState } = useAuth();
  const [isPassModalOpen, setIsPassModalOpen] = useState(false);

  if (logoutState) {
    const pending = logoutState === "pending";
    return (
      <main className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
        <section className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 text-slate-900 shadow-sm">
          <h1 className="text-lg font-bold">Выход из системы</h1>
          <p role={pending ? "status" : "alert"} className="mt-2 text-sm text-slate-600">
            {pending ? "Завершаем сеанс…" : "Не удалось подтвердить выход. Доступ к приложению заблокирован до повторного выхода."}
          </p>
          {!pending && (
            <button type="button" onClick={logout} className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700">
              Повторить выход
            </button>
          )}
        </section>
      </main>
    );
  }

  if (loading)
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent"></div>
      </div>
    );

  return (
    <Router>
      <ViewerSectionMemory user={user} />
      <Suspense
        fallback={
          <div className="flex h-screen items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent"></div>
          </div>
        }
      >
        {!isAuth ? (
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="*" element={<Navigate to="/login" replace />} />
          </Routes>
        ) : (
          <div className="flex h-screen flex-col bg-gray-50 has-[.case-list-dashboard]:overflow-auto [&:has(.case-list-dashboard)>header]:relative">
            <Header />

            <main className="flex min-h-0 flex-1 flex-col pt-2 has-[>.case-list-dashboard]:flex-[1_0_auto] has-[>.case-list-dashboard]:pt-0 has-[>.tasks-page]:overflow-auto">
              <Routes>
                <Route path="/" element={<Navigate to="/profile" replace />} />
                <Route path="/login" element={<Navigate to="/profile" replace />} />
                <Route path="/dashboard" element={<CaseListRoute Dashboard={LocoDashboard} />} />
                <Route
                  path="/profile"
                  element={
                    <PersonalAccountPage onChangePassword={() => setIsPassModalOpen(true)} />
                  }
                />
                <Route
                  path="/tasks"
                  element={user?.restricted_access ? <Navigate to="/profile" replace /> : <TasksPage />}
                />
                {!user?.restricted_access && (
                  <>
                    <Route path="/train" element={<CaseListRoute Dashboard={TrainDashboard} />} />
                    <Route
                      path="/train/product-passports"
                      element={
                        <ProductPassportsPage key="train" direction="train" />
                      }
                    />
                    <Route
                      path="/train/equipment-management"
                      element={
                        <EquipmentManagementPage key="train" direction="train" />
                      }
                    />
                    <Route
                      path="/equipment-management"
                      element={<EquipmentManagementPage key="loco" />}
                    />
                    <Route
                      path="/product-passports"
                      element={<ProductPassportsPage />}
                    />
                    <Route path="/omega-stock" element={<OmegaStockPage />} />
                    <Route path="/admin/users" element={<AdminUsersPage />} />
                  </>
                )}
                <Route
                  path="*"
                  element={<Navigate to={getHomeSection(user)} replace />}
                />
              </Routes>
            </main>

            <ChangePasswordModal
              isOpen={isPassModalOpen}
              onClose={() => setIsPassModalOpen(false)}
            />
          </div>
        )}
      </Suspense>
    </Router>
  );
}
