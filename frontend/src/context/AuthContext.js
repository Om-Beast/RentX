import { createContext, useContext } from "react";
import axios from "axios";
export const AuthContext = createContext(null);
export const api = axios.create({ timeout: 15000 });
export function clearSession() {
  localStorage.removeItem("rentx_token");
  localStorage.removeItem("rentx_user");
}
api.interceptors.request.use((config) => {
  const token = localStorage.getItem("rentx_token");
  if (token) config.headers.Authorization = "Bearer " + token;
  return config;
});
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.data?.error?.message)
      error.message = error.response.data.error.message;
    if (
      error.response?.status === 401 &&
      error.config?.headers?.Authorization ===
        "Bearer " + localStorage.getItem("rentx_token")
    ) {
      clearSession();
      window.dispatchEvent(new Event("rentx:signed-out"));
    }
    return Promise.reject(error);
  },
);
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("Missing AuthProvider");
  return context;
}
