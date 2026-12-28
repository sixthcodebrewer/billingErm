import { useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { api } from "../services/api";
import { useAuthStore } from "../stores/authStore";

export default function LoginPage() {
  const navigate = useNavigate();
  const setAuth = useAuthStore((state) => state.setAuth);
  const { register, handleSubmit, formState: { errors, isSubmitting }, setError } =
    useForm();

  const submit = handleSubmit(async (values) => {
    try {
      const response = await api.post("/auth/login", values);
      setAuth(response.data.data.accessToken, response.data.data.refreshToken, response.data.data.user);
      navigate("/", { replace: true });
    } catch (error) {
      const message =
        error?.response?.data?.error?.message ??
        error?.message ??
        "Login failed";
      setError("root", { message });
    }
  });

  return (
    <main className="login">
      <form onSubmit={submit}>
        <div className="brand">SmartShop</div>
        <h1>Seller sign in</h1>
        <label>
          Email
          <input
            type="email"
            autoComplete="email"
            {...register("email", { required: "Email is required" })}
          />
        </label>
        {errors.email && <span className="error">{errors.email.message}</span>}
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            {...register("password", { required: "Password is required" })}
          />
        </label>
        {errors.password && <span className="error">{errors.password.message}</span>}
        {errors.root && <span className="error">{errors.root.message}</span>}
        <button disabled={isSubmitting}>{isSubmitting ? "Signing in..." : "Sign in"}</button>
      </form>
    </main>
  );
}
