import {
  createContext,
  useState,
  useEffect,
  useContext,
  useCallback,
  useRef,
} from "react";
import api from "../api/api";
import { queryClient } from "../providers/queryClient";

const AuthContext = createContext({});
const LOGOUT_INTENT_KEY = "session:logout-pending";

function hasLogoutIntent() {
  try {
    return window.localStorage.getItem(LOGOUT_INTENT_KEY) === "1";
  } catch {
    return false;
  }
}

function persistLogoutIntent(pending) {
  try {
    if (pending) window.localStorage.setItem(LOGOUT_INTENT_KEY, "1");
    else window.localStorage.removeItem(LOGOUT_INTENT_KEY);
  } catch {
    // Без доступа к хранилищу блокировка остаётся в текущей вкладке.
  }
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isAuth, setIsAuth] = useState(false);
  const [loading, setLoading] = useState(() => !hasLogoutIntent());
  const [logoutState, setLogoutState] = useState(() => hasLogoutIntent() ? "retry" : null);
  const logoutRequested = useRef(logoutState !== null);
  const logoutRunning = useRef(false);
  const currentCheck = useRef(null);

  const blockSession = useCallback((state) => {
    logoutRequested.current = true;
    currentCheck.current?.abort();
    setUser(null);
    setIsAuth(false);
    setLoading(false);
    setLogoutState(state);
    queryClient.clear();
  }, []);

  const fetchUser = useCallback(async () => {
    if (logoutRequested.current || hasLogoutIntent()) return;
    currentCheck.current?.abort();
    const request = new AbortController();
    currentCheck.current = request;
    const canAccept = () =>
      !request.signal.aborted && !logoutRequested.current && !hasLogoutIntent();
    try {
      const res = await api.get("/users/me", { signal: request.signal });
      if (!canAccept()) return;
      setUser(res.data);
      setIsAuth(true);
    } catch (err) {
      if (canAccept() && [401, 403].includes(err.response?.status)) {
        setUser(null);
        setIsAuth(false);
        queryClient.clear();
      }
    } finally {
      if (currentCheck.current === request) {
        currentCheck.current = null;
        if (canAccept()) setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const syncLogout = ({ key, newValue }) => {
      if (key !== LOGOUT_INTENT_KEY || logoutRunning.current) return;
      if (newValue === "1") {
        blockSession("retry");
      } else if (logoutRequested.current) {
        logoutRequested.current = false;
        setLogoutState(null);
      }
    };
    void fetchUser();
    const timer = setInterval(fetchUser, 60000);
    window.addEventListener("focus", fetchUser);
    window.addEventListener("storage", syncLogout);
    return () => {
      currentCheck.current?.abort();
      clearInterval(timer);
      window.removeEventListener("focus", fetchUser);
      window.removeEventListener("storage", syncLogout);
    };
  }, [blockSession, fetchUser]);

  const login = async () => {
    await fetchUser();
  };

  const logout = async () => {
    if (logoutRunning.current) return;
    logoutRunning.current = true;
    blockSession("pending");
    persistLogoutIntent(true);
    try {
      await api.post("/auth/logout", null, { timeout: 10_000 });
      persistLogoutIntent(false);
      logoutRequested.current = false;
      setLogoutState(null);
    } catch {
      setLogoutState("retry");
    } finally {
      logoutRunning.current = false;
    }
  };

  return (
    <AuthContext.Provider
      value={{ user, isAuth, login, logout, logoutState, loading, setUser }}
    >
      {children}
    </AuthContext.Provider>
  );
};

// Контекст и его хук сохраняют единый публичный интерфейс для существующих страниц
// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => useContext(AuthContext);
