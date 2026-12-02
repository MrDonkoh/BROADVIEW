"use client";

import React, { useEffect, useState } from "react";
import { Download, Smartphone, CheckCircle2, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export function PwaRegistration({ compact = false }: { compact?: boolean }) {
  const [swRegistered, setSwRegistered] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Check standalone display mode
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone ===
        true;
    setIsInstalled(standalone);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then(() => {
          setSwRegistered(true);
        })
        .catch(() => {
          setSwRegistered(false);
        });
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setIsInstalled(true);
      }
      setDeferredPrompt(null);
    } else {
      setShowIosGuide(true);
    }
  };

  if (compact) {
    return (
      <div className="flex items-center gap-2">
        {isInstalled ? (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            PWA Installed
          </span>
        ) : (
          <button
            type="button"
            onClick={handleInstallClick}
            className="group inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--grims-gold-muted)] px-3.5 py-2 text-xs font-bold text-[#7a5f1f] transition-all hover:bg-[#B8974B] hover:text-white cursor-pointer"
            title="Install GRIMS on Android, iOS, or Desktop"
          >
            <Download className="w-3.5 h-3.5 transition-transform group-hover:translate-y-0.5" />
            <span className="hidden sm:inline">Install App</span>
          </button>
        )}

        {showIosGuide && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
            <div className="bg-white rounded-md border border-slate-200 max-w-md w-full p-6 shadow-xl text-slate-900">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-[#0A192F]" />
                  <h3 className="text-sm font-bold text-[#0A192F] uppercase tracking-wider">
                    Install GRIMS PWA (Android / iOS)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIosGuide(false)}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-3 text-xs text-slate-700 leading-relaxed">
                <p>
                  <strong>GRIMS</strong> is configured as an installable
                  Progressive Web App with an offline shell (`sw.js`Status:{" "}
                  <span className="font-mono font-semibold text-emerald-700">
                    {swRegistered ? "ACTIVE" : "READY"}
                  </span>
                  ).
                </p>
                <div className="bg-slate-50 border border-slate-200 rounded p-3 space-y-1.5">
                  <p className="font-semibold text-[#0A192F]">
                    On Android (Chrome / Edge):
                  </p>
                  <p>
                    Open the browser menu (⋮) and select{" "}
                    <strong>&ldquo;Add to Home screen&rdquo;</strong> or{" "}
                    <strong>&ldquo;Install app&rdquo;</strong>.
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded p-3 space-y-1.5">
                  <p className="font-semibold text-[#0A192F]">
                    On iOS / iPadOS (Safari):
                  </p>
                  <p>
                    Tap the <strong>Share</strong> icon in the Safari toolbar
                    and select <strong>&ldquo;Add to Home Screen&rdquo;</strong>.
                  </p>
                </div>
              </div>
              <div className="mt-5 flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowIosGuide(false)}
                  className="px-4 py-2 rounded bg-[#0A192F] text-white text-xs font-semibold hover:bg-[#132A4A] cursor-pointer"
                >
                  Close Instructions
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return null;
}
