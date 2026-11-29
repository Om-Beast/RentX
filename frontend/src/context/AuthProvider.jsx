import { useState, useEffect, useCallback } from "react";
import { api, AuthContext, clearSession } from "./AuthContext";
function restore() {
  try {
    const token = localStorage.getItem("rentx_token"),
      user = JSON.parse(localStorage.getItem("rentx_user"));
    return token && user ? { token, user } : null;
  } catch {
    return null;
  }
}
export function AuthProvider({ children }) {
  const [session, setSession] = useState(restore);
  const logout = useCallback(() => {
    clearSession();
    setSession(null);
  }, []);
  useEffect(() => {
    function sync() {
      setSession(restore());
    }
    window.addEventListener("rentx:signed-out", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("rentx:signed-out", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const login = useCallback(async (email, password) => {
    const { data } = await api.post("/api/auth/login", { email, password });
    localStorage.setItem("rentx_token", data.token);
    localStorage.setItem("rentx_user", JSON.stringify(data.user));
    setSession({ token: data.token, user: data.user });
    return data.user;
  }, []);
  const register = useCallback(
    async (name, email, password, role = "CUSTOMER") =>
      (await api.post("/api/auth/register", { name, email, password, role }))
        .data.user,
    [],
  );
  return (
    <AuthContext.Provider
      value={{
        user: session?.user,
        token: session?.token,
        isAuthenticated: !!session,
        loading: false,
        login,
        logout,
        register,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
