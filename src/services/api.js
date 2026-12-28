import axios from "axios";
import { useAuthStore } from "../stores/authStore";

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? "http://localhost:4000/api"
});

let refreshPromise;

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const request = error.config;
    const isAuthRequest = request?.url?.includes("/auth/");
    if (error.response?.status !== 401 || !request || request._retry || isAuthRequest) {
      return Promise.reject(error);
    }

    request._retry = true;
    const auth = useAuthStore.getState();
    if (!auth.refreshToken) {
      auth.logout();
      window.location.assign("/login");
      return Promise.reject(error);
    }

    try {
      if (!refreshPromise) {
        refreshPromise = axios
          .post(`${api.defaults.baseURL}/auth/refresh`, {
            refreshToken: auth.refreshToken
          })
          .then((response) => response.data.data)
          .finally(() => {
            refreshPromise = null;
          });
      }

      const tokens = await refreshPromise;
      const currentAuth = useAuthStore.getState();
      currentAuth.setAuth(tokens.accessToken, tokens.refreshToken, currentAuth.user);
      request.headers.Authorization = `Bearer ${tokens.accessToken}`;
      return api(request);
    } catch (refreshError) {
      useAuthStore.getState().logout();
      window.location.assign("/login");
      return Promise.reject(refreshError);
    }
  }
);
