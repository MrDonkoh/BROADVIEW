"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Eye,
  EyeOff,
  Lock,
  AlertTriangle,
  KeyRound,
  CheckCircle2,
  ArrowRight,
  MapPin,
  User,
  X,
} from "lucide-react";
import { BRAND } from "@/lib/shared/platform-logo";

const LOGIN_PHOTOS: string[] = [];
const OFFICES = ["Regional Office", "Madina", "Newtown", "Dome", "Tema", "AMA Zonal", "Weija"];

const inputCls =
  "w-full rounded-xl border border-black/10 bg-white px-3.5 py-3 text-sm text-[#0B0F17] placeholder:text-black/30 transition focus:outline-none focus:ring-2 focus:ring-[#B8974B]/30 focus:border-[#B8974B]";
const labelCls = "mb-1.5 block text-sm font-medium";
import { PwaRegistration } from "@/components/pwa/PwaRegistration";
import { SessionUser } from "@/types/database";



export default function LoginPage() {
  const router = useRouter();

  const [slide, setSlide] = useState(0);
  useEffect(() => { if (LOGIN_PHOTOS.length === 0) return; const t = setInterval(() => setSlide((i) => (i + 1) % LOGIN_PHOTOS.length), 6000); return () => clearInterval(t); }, []);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberSession, setRememberSession] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // First-login mandatory password change workflow state
  const [pendingPasswordChangeUser, setPendingPasswordChangeUser] =
    useState<SessionUser | null>(null);
  const [currentTempPassword, setCurrentTempPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [pwChangeError, setPwChangeError] = useState<string | null>(null);
  const [pwChangeLoading, setPwChangeLoading] = useState(false);

  // Administrator-controlled account recovery modal state
  const [showRecoveryModal, setShowRecoveryModal] = useState(false);
  const [recoveryUsername, setRecoveryUsername] = useState("");
  const [recoveryEmployeeId, setRecoveryEmployeeId] = useState("");
  const [recoveryReason, setRecoveryReason] = useState("");
  const [recoveryFeedback, setRecoveryFeedback] = useState<string | null>(null);
  const [recoverySubmitting, setRecoverySubmitting] = useState(false);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorCode(null);
    setErrorMessage(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim(),
          password,
          rememberSession,
        }),
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        setErrorCode(data.code || "AUTH_ERROR");
        setErrorMessage(
          data.message || "Authentication failed. Please verify your credentials."
        );
        setLoading(false);
        return;
      }

      const signedInUser = data.user as SessionUser;
      if (signedInUser.mustChangePassword) {
        setPendingPasswordChangeUser(signedInUser);
        setCurrentTempPassword(password);
        setLoading(false);
        return;
      }

      router.push("/dashboard");
      router.refresh();
    } catch {
      setErrorCode("NETWORK_ERROR");
      setErrorMessage(
        "Unable to reach the authentication server. Check your connection."
      );
      setLoading(false);
    }
  };

  const handleMandatoryPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwChangeError(null);

    if (newPassword !== confirmNewPassword) {
      setPwChangeError("New password and confirmation do not match.");
      return;
    }

    setPwChangeLoading(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: currentTempPassword,
          newPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setPwChangeError(
          data.message || "Unable to update password. Please verify policy requirements."
        );
        setPwChangeLoading(false);
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setPwChangeError("Network error while updating password.");
      setPwChangeLoading(false);
    }
  };

  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoverySubmitting(true);
    setRecoveryFeedback(null);
    try {
      const res = await fetch("/api/auth/recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: recoveryUsername,
          employeeId: recoveryEmployeeId,
          reason: recoveryReason,
        }),
      });
      const data = await res.json();
      setRecoveryFeedback(
        data.message ||
          "Recovery request submitted to the Regional System Administrator."
      );
      setRecoveryUsername("");
      setRecoveryEmployeeId("");
      setRecoveryReason("");
    } catch {
      setRecoveryFeedback(
        "Unable to submit recovery request at this time. Contact Regional MIS directly."
      );
    } finally {
      setRecoverySubmitting(false);
    }
  };



  return (
    <div className="grims-app relative min-h-screen lg:grid lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <aside className="relative isolate hidden overflow-hidden text-white lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-14">
        {LOGIN_PHOTOS.map((p, i) => (
          <img key={p} src={p} alt="" aria-hidden className={`absolute inset-0 -z-10 h-full w-full object-cover transition-opacity duration-[1400ms] ${i === slide ? "opacity-100 grims-ken" : "opacity-0"}`} />
        ))}
        <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-[#0B1626]/92 via-[#0B1626]/45 to-[#0B1626]/55" />

        <div className="relative z-10 flex items-center justify-between">
          <a href="/" className="group inline-flex items-center gap-2.5 rounded-full bg-white/95 py-1.5 pl-1.5 pr-4 text-[var(--grims-ink)] shadow-lg">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white p-[3px]"><img src={BRAND.emblem} alt="BROADVIEW" className="h-full w-full object-contain" /></span>
            <span className="text-[16px] font-black tracking-tight">BROADVIEW</span>
          </a>
          <a href="/" className="rounded-full border border-white/30 bg-white/10 px-4 py-2 text-[11px] font-bold uppercase tracking-[0.14em] backdrop-blur transition hover:bg-white/20">← Back to home</a>
        </div>

        <div className="relative z-10 max-w-xl">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-[0.18em] backdrop-blur">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Lending management platform
          </div>
          <h1 className="grims-display text-[clamp(2.4rem,4vw,4rem)]">
            Where Ghana&apos;s small businesses{" "}
            <span className="text-[#F1D58E]">begin to grow.</span>
          </h1>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-white/80">
            BROADVIEW puts head office and every branch on one secure platform, so each cedi lent, collected and recorded works for a trader, a seamstress, a farmer, a neighbour.
          </p>
          <div className="mt-6 flex gap-1.5">
            {LOGIN_PHOTOS.map((_, i) => (
              <button key={i} type="button" aria-label={`Photo ${i + 1}`} onClick={() => setSlide(i)} className={`h-1.5 rounded-full transition-all ${i === slide ? "w-8 bg-white" : "w-3 bg-white/40"}`} />
            ))}
          </div>
        </div>

        <div className="relative z-10">
          <div className="mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.15em] text-white/70">
            <MapPin className="h-3.5 w-3.5 text-[#F1D58E]" /> Offices on the platform
          </div>
          <div className="flex flex-wrap gap-2">
            {OFFICES.map((o) => (
              <span key={o} className="rounded-full border border-white/25 bg-white/10 px-3 py-1 text-xs font-semibold backdrop-blur">{o}</span>
            ))}
          </div>
        </div>
      </aside>

      {/* Sign-in panel */}
      <main className="relative flex min-h-screen flex-col overflow-hidden">
        <div aria-hidden className="grims-aurora !absolute" />
                <div className="relative z-10 flex justify-end p-4">
          <PwaRegistration compact />
        </div>
        <div className="relative z-10 flex flex-1 items-center justify-center px-4 pb-10 sm:px-8">
          <div className="w-full max-w-md">
            {/* compact brand for small screens */}
            <div className="mb-8 flex items-center justify-between lg:hidden">
              <a href="/" className="flex items-center gap-3">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-sm font-bold" style={{ background: "var(--grims-navy)", color: "var(--grims-gold)" }}>B</span>
                <div>
                  <div className="text-lg font-bold tracking-tight" style={{ color: "var(--grims-ink)" }}>BROADVIEW</div>
                  <div className="text-[11px] font-medium" style={{ color: "var(--grims-ink-tertiary)" }}>Lending platform</div>
                </div>
              </a>
              <a href="/" className="text-[11px] font-medium uppercase tracking-wider hover:underline" style={{ color: "var(--grims-ink-tertiary)" }}>← Home</a>
            </div>

            <div className="grims-rise relative overflow-hidden rounded-3xl border border-white/80 bg-white/80 p-7 backdrop-blur-xl sm:p-9" style={{ boxShadow: "var(--shadow-lg)" }}>
              <div aria-hidden className="grims-hairline absolute inset-x-0 top-0" />
              <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-44 w-44 rounded-full bg-[#C5A059]/15 blur-3xl" />
              {pendingPasswordChangeUser ? (
                <form onSubmit={handleMandatoryPasswordChange} className="space-y-5">
                  <div>
                    <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 ring-1 ring-amber-300">
                      <KeyRound className="h-5 w-5 text-amber-600" />
                    </div>
                    <h2 className="text-2xl font-bold tracking-tight" style={{ color: "var(--grims-ink)" }}>Set your new password</h2>
                    <p className="mt-1.5 text-sm" style={{ color: "var(--grims-ink-tertiary)" }}>
                      Welcome, <span className="font-medium" style={{ color: "var(--grims-ink)" }}>{pendingPasswordChangeUser.fullName}</span>. You signed in with a temporary password — choose your own to continue.
                    </p>
                  </div>

                  {pwChangeError && (
                    <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                      <span>{pwChangeError}</span>
                    </div>
                  )}

                  <div>
                    <label className={labelCls} style={{ color: "var(--grims-ink-secondary)" }}>New password</label>
                    <div className="relative">
                      <input
                        type={showNewPassword ? "text" : "password"}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        className={`${inputCls} pr-11`}
                        style={{ borderColor: "var(--grims-border)", color: "var(--grims-ink)" }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword(!showNewPassword)}
                        aria-label={showNewPassword ? "Hide password" : "Show password"}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-gray-400 hover:bg-black/5 hover:text-black"
                      >
                        {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <p className="mt-1.5 text-xs" style={{ color: "var(--grims-ink-tertiary)" }}>At least 8 characters, with upper- and lower-case letters and a number.</p>
                  </div>

                  <div>
                    <label className={labelCls} style={{ color: "var(--grims-ink-secondary)" }}>Confirm new password</label>
                    <input
                      type={showNewPassword ? "text" : "password"}
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      className={inputCls}
                      style={{ borderColor: "var(--grims-border)", color: "var(--grims-ink)" }}
                    />
                  </div>

                  <div className="flex gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setPendingPasswordChangeUser(null)}
                      className="rounded-full border px-5 py-3 text-sm font-medium hover:bg-black/5 cursor-pointer"
                      style={{ borderColor: "var(--grims-border-strong)", color: "var(--grims-ink-secondary)" }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={pwChangeLoading}
                      className="grims-btn-primary flex-1 justify-center disabled:opacity-60 !py-3"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {pwChangeLoading ? "Saving…" : "Save and continue"}
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleSignIn} className="space-y-5">
                  <div>
                    <h2 className="text-2xl font-bold tracking-tight" style={{ color: "var(--grims-ink)" }}>Sign in</h2>
                    <p className="mt-1.5 text-sm" style={{ color: "var(--grims-ink-tertiary)" }}>Use the username and password given to you by the Regional System Administrator.</p>
                  </div>

                  {errorMessage && (
                    <div
                      role="alert"
                      className={`flex items-start gap-3 rounded-lg border p-3.5 text-sm ${
                        errorCode === "ACCOUNT_SUSPENDED" || errorCode === "OFFICE_INACTIVE"
                          ? "border-amber-200 bg-amber-50 text-amber-800"
                          : "border-red-200 bg-red-50 text-red-700"
                      }`}
                    >
                      <AlertTriangle className={`mt-0.5 h-4 w-4 shrink-0 ${errorCode === "ACCOUNT_SUSPENDED" || errorCode === "OFFICE_INACTIVE" ? "text-amber-600" : "text-red-600"}`} />
                      <div>
                        <div className="font-semibold">
                          {errorCode === "ACCOUNT_SUSPENDED"
                            ? "This account is suspended"
                            : errorCode === "OFFICE_INACTIVE"
                            ? "Your office is not active"
                            : "Couldn't sign you in"}
                        </div>
                        <p className="mt-0.5 leading-relaxed">{errorMessage}</p>
                      </div>
                    </div>
                  )}

                  <div>
                    <label htmlFor="grims-username" className={labelCls} style={{ color: "var(--grims-ink-secondary)" }}>Username</label>
                    <div className="relative">
                      <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                      <input
                        id="grims-username"
                        name="username"
                        type="text"
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="firstname.lastname"
                        className={`${inputCls} pl-10`}
                        style={{ borderColor: "var(--grims-border)", color: "var(--grims-ink)" }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label htmlFor="grims-password" className="text-sm font-medium" style={{ color: "var(--grims-ink-secondary)" }}>Password</label>
                      <button
                        type="button"
                        onClick={() => {
                          setRecoveryUsername(username);
                          setShowRecoveryModal(true);
                        }}
                        className="text-sm font-medium underline-offset-4 hover:underline cursor-pointer"
                        style={{ color: "var(--grims-ink)" }}
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                      <input
                        id="grims-password"
                        name="password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className={`${inputCls} pl-10 pr-11`}
                        style={{ borderColor: "var(--grims-border)", color: "var(--grims-ink)" }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-gray-400 hover:bg-black/5 hover:text-black"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <label className="flex cursor-pointer select-none items-center gap-2.5 text-sm" style={{ color: "var(--grims-ink-secondary)" }}>
                    <input
                      type="checkbox"
                      checked={rememberSession}
                      onChange={(e) => setRememberSession(e.target.checked)}
                      className="h-4 w-4 rounded border-gray-300 accent-[var(--grims-navy)]"
                    />
                    Keep me signed in on this computer
                  </label>

                  <button
                    type="submit"
                    disabled={loading}
                    className="grims-btn-primary grims-shimmer group w-full justify-center disabled:opacity-60 !py-3.5 text-sm"
                  >
                    {loading ? "Signing in…" : "Sign in"}
                    {!loading && <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />}
                  </button>
                </form>
              )}
            </div>

            <p className="mt-6 text-center text-xs leading-relaxed" style={{ color: "var(--grims-ink-tertiary)" }}>
              For authorised staff only. Accounts are created by your System Administrator, and every sign-in is recorded.
            </p>
          </div>
        </div>
        <footer className="px-4 pb-6 text-center text-xs" style={{ color: "var(--grims-ink-tertiary)" }}>
          © {new Date().getFullYear()} BROADVIEW
        </footer>
      </main>

      {/* Forgot password — administrator-controlled recovery */}
      {showRecoveryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm" style={{ background: "rgba(20,16,8,0.45)" }}>
          <div className="grims-pop w-full max-w-md rounded-3xl border border-black/10 p-7" style={{ background: "#F7F4EC", boxShadow: "var(--shadow-lg)" }}>
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h3 className="text-xl font-bold tracking-tight" style={{ color: "var(--grims-ink)" }}>Forgot your password?</h3>
                <p className="mt-1 text-sm" style={{ color: "var(--grims-ink-tertiary)" }}>Send a request to the Regional System Administrator. They will give you a temporary password.</p>
              </div>
              <button type="button" onClick={() => { setRecoveryFeedback(null); setShowRecoveryModal(false); }} aria-label="Close" className="rounded-md p-1 text-gray-400 hover:bg-black/5 hover:text-black">
                <X className="h-5 w-5" />
              </button>
            </div>

            {recoveryFeedback ? (
              <div className="space-y-4">
                <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{recoveryFeedback}</span>
                </div>
                <button
                  type="button"
                  onClick={() => { setRecoveryFeedback(null); setShowRecoveryModal(false); }}
                  className="grims-btn-primary w-full justify-center !py-3"
                >
                  Back to sign in
                </button>
              </div>
            ) : (
              <form onSubmit={handleRecoverySubmit} className="space-y-4">
                <div>
                  <label className={labelCls} style={{ color: "var(--grims-ink-secondary)" }}>Username</label>
                  <input type="text" required value={recoveryUsername} onChange={(e) => setRecoveryUsername(e.target.value)} placeholder="firstname.lastname" autoCapitalize="none" className={inputCls} style={{ borderColor: "var(--grims-border)", color: "var(--grims-ink)" }} />
                </div>
                <div>
                  <label className={labelCls} style={{ color: "var(--grims-ink-secondary)" }}>Staff ID</label>
                  <input type="text" required value={recoveryEmployeeId} onChange={(e) => setRecoveryEmployeeId(e.target.value)} placeholder="Your employee ID" className={inputCls} style={{ borderColor: "var(--grims-border)", color: "var(--grims-ink)" }} />
                </div>
                <div>
                  <label className={labelCls} style={{ color: "var(--grims-ink-secondary)" }}>Note to the administrator</label>
                  <textarea required rows={2} value={recoveryReason} onChange={(e) => setRecoveryReason(e.target.value)} placeholder="e.g. I forgot my password" className={inputCls} style={{ borderColor: "var(--grims-border)", color: "var(--grims-ink)" }} />
                </div>
                <div className="flex gap-3 pt-1">
                  <button type="button" onClick={() => setShowRecoveryModal(false)} className="rounded-full border px-5 py-3 text-sm font-medium hover:bg-black/5 cursor-pointer" style={{ borderColor: "var(--grims-border-strong)", color: "var(--grims-ink-secondary)" }}>
                    Cancel
                  </button>
                  <button type="submit" disabled={recoverySubmitting} className="grims-btn-primary flex-1 justify-center disabled:opacity-60 !py-3">
                    {recoverySubmitting ? "Sending…" : "Send request"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
