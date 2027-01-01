"use client";

import React, { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Lock, Mail, User, Sparkles, Loader2, ArrowRight, Eye, EyeOff } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";

export interface AuthFormProps {
  initialMode?: "login" | "register";
  returnUrl?: string;
  onSuccess?: (user: unknown, token: string, isRegister: boolean) => void;
  isModal?: boolean;
  onClose?: () => void;
}

export function sanitizeReturnUrl(url?: string | null): string {
  if (!url) return "/";
  if (url.startsWith("/") && !url.startsWith("//") && !url.includes("://")) {
    return url;
  }
  return "/";
}

export function AuthForm({
  initialMode = "login",
  returnUrl: propReturnUrl,
  onSuccess,
  isModal = false,
}: AuthFormProps) {
  const searchParams = useSearchParams();

  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [showPassword, setShowPassword] = useState(false);

  const [loginIdentifier, setLoginIdentifier] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  const [registerEmail, setRegisterEmail] = useState("");
  const [registerUsername, setRegisterUsername] = useState("");
  const [registerDisplayName, setRegisterDisplayName] = useState("");
  const [registerPassword, setRegisterPassword] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rawReturnUrl = propReturnUrl || searchParams?.get("returnUrl") || "/";
  const targetReturnUrl = sanitizeReturnUrl(rawReturnUrl);

  const calculatePasswordStrength = (pass: string) => {
    if (!pass) return { score: 0, label: "", color: "" };
    if (pass.length < 6) return { score: 1, label: "Too short", color: "bg-destructive" };
    const hasNum = /\d/.test(pass);
    const hasSpecial = /[^A-Za-z0-9]/.test(pass);
    const hasUpper = /[A-Z]/.test(pass);

    if (pass.length >= 10 && (hasNum || hasSpecial) && hasUpper) {
      return { score: 3, label: "Strong", color: "bg-[var(--positive)]" };
    }
    if (pass.length >= 6 && (hasNum || hasSpecial || hasUpper)) {
      return { score: 2, label: "Good", color: "bg-[var(--brand)]" };
    }
    return { score: 1, label: "Weak", color: "bg-destructive" };
  };

  const passwordStrength = calculatePasswordStrength(registerPassword);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await apiFetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          usernameOrEmail: loginIdentifier,
          password: loginPassword,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Login failed");
      }

      if (typeof window !== "undefined" && data.token) {
        localStorage.setItem("curio_token", data.token);
      }

      if (onSuccess) {
        onSuccess(data.user, data.token, false);
      } else {
        const dest = targetReturnUrl === "/" ? "/curio" : targetReturnUrl;
        window.location.href = dest;
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to log in");
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await apiFetch("/api/v1/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: registerEmail,
          username: registerUsername,
          displayName: registerDisplayName || registerUsername,
          password: registerPassword,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Registration failed");
      }

      if (typeof window !== "undefined" && data.token) {
        localStorage.setItem("curio_token", data.token);
      }

      if (onSuccess) {
        onSuccess(data.user, data.token, true);
      } else {
        const dest = targetReturnUrl === "/" ? "/curio" : targetReturnUrl;
        window.location.href = dest;
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create account");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full">
      <div className="p-3 pb-0">
        <div className="asp-connected-group w-full flex">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
            }}
            className={`asp-connected-btn flex-1 ${mode === "login" ? "active" : ""}`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError(null);
            }}
            className={`asp-connected-btn flex-1 ${mode === "register" ? "active" : ""}`}
          >
            Create Handle
          </button>
        </div>
      </div>

      <div className="p-6">
        {error && (
          <div className="mb-5 p-3 rounded-xl bg-secondary text-xs font-medium text-destructive">
            {error}
          </div>
        )}

        {mode === "login" ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-foreground mb-1.5">
                Username or Email
              </label>
              <div className="relative flex items-center">
                <User className="absolute left-3.5 w-4 h-4 text-muted-foreground pointer-events-none" />
                <input
                  type="text"
                  required
                  autoFocus={!isModal}
                  value={loginIdentifier}
                  onChange={(e) => setLoginIdentifier(e.target.value)}
                  placeholder="curator or curator@curio.local"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-secondary text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:bg-background focus:ring-2 focus:ring-[var(--brand)] transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-foreground mb-1.5">
                Password
              </label>
              <div className="relative flex items-center">
                <Lock className="absolute left-3.5 w-4 h-4 text-muted-foreground pointer-events-none" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-secondary text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:bg-background focus:ring-2 focus:ring-[var(--brand)] transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 text-muted-foreground hover:text-foreground p-1 cursor-pointer"
                  title={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-3 rounded-[12px] bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-mono font-medium hover:opacity-90 disabled:opacity-50 transition-opacity flex items-center justify-center gap-2 cursor-pointer"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{loading ? "Signing in..." : "Sign In to Curio"}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setError(null);
                }}
                className="text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                Need an account? <span className="font-semibold underline">Create handle</span>
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleRegister} className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Email Address
              </label>
              <div className="relative flex items-center">
                <Mail className="absolute left-3.5 w-4 h-4 text-muted-foreground pointer-events-none" />
                <input
                  type="email"
                  required
                  autoFocus={!isModal}
                  value={registerEmail}
                  onChange={(e) => setRegisterEmail(e.target.value)}
                  placeholder="curator@curio.local"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-secondary text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:bg-background focus:ring-2 focus:ring-[var(--brand)] transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Curator Handle (@username)
              </label>
              <div className="relative flex items-center">
                <span className="absolute left-3.5 text-muted-foreground font-mono text-sm pointer-events-none">
                  @
                </span>
                <input
                  type="text"
                  required
                  minLength={4}
                  maxLength={30}
                  value={registerUsername}
                  onChange={(e) =>
                    setRegisterUsername(
                      e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "")
                    )
                  }
                  placeholder="handle (min 4 chars)"
                  className="w-full pl-8 pr-4 py-2.5 rounded-xl bg-secondary text-sm font-mono text-foreground placeholder:text-muted-foreground focus:outline-none focus:bg-background focus:ring-2 focus:ring-[var(--brand)] transition-colors"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Display Name (Optional)
              </label>
              <input
                type="text"
                value={registerDisplayName}
                onChange={(e) => setRegisterDisplayName(e.target.value)}
                placeholder="e.g. Roland Barthes"
                className="w-full px-4 py-2.5 rounded-xl bg-secondary text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:bg-background focus:ring-2 focus:ring-[var(--brand)] transition-colors"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-foreground mb-1">
                Password (min 6 characters)
              </label>
              <div className="relative flex items-center">
                <Lock className="absolute left-3.5 w-4 h-4 text-muted-foreground pointer-events-none" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  value={registerPassword}
                  onChange={(e) => setRegisterPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-secondary text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:bg-background focus:ring-2 focus:ring-[var(--brand)] transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 text-muted-foreground hover:text-foreground p-1 cursor-pointer"
                  title={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {registerPassword.length > 0 && (
                <div className="mt-2 space-y-1">
                  <div className="flex items-center gap-1.5 h-1.5">
                    {[1, 2, 3].map((level) => (
                      <div
                        key={level}
                        className={`h-full flex-1 rounded-full transition-all duration-300 ${
                          passwordStrength.score >= level
                            ? passwordStrength.color
                            : "bg-secondary"
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-xs font-mono text-muted-foreground">
                    Strength:{" "}
                    <strong className="font-semibold text-foreground">
                      {passwordStrength.label}
                    </strong>
                  </span>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-3 py-3 rounded-[12px] bg-[var(--brand)] text-[var(--brand-foreground)] text-xs font-mono font-medium hover:opacity-90 disabled:opacity-50 transition-opacity flex items-center justify-center gap-2 cursor-pointer"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{loading ? "Creating account..." : "Create Curio Handle"}</span>
              <Sparkles className="w-4 h-4" />
            </button>

            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError(null);
                }}
                className="text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                Already have an account? <span className="font-semibold underline">Sign in</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
