import React, { createContext, useContext, useEffect, useState } from "react";
import { apiFetch } from "../api/client";

export interface ClientBranding {
  app_title: string;
  org_name: string;
  logo_url: string;
  logo_data_url: string;
  accent_hex: string;
  glass_preset: "liquid-glass" | "crisp" | "matte";
  default_mode: "light" | "system" | "dark";
  currency_symbol: string;
  currency_code: "INR" | "USD" | "GBP";
  terminology: Record<string, string>;
}

export const FIXED_TERMINOLOGY: Record<string, string> = {
  warehouse: "Site",
  warehouses: "Sites",
  department: "Department",
  employee: "Staff",
  employees: "Staff",
};

export const DEFAULT_BRANDING: ClientBranding = {
  app_title: "Warden",
  org_name: "Warden Operations",
  logo_url: "",
  logo_data_url: "",
  accent_hex: "#0f766e",
  glass_preset: "liquid-glass",
  default_mode: "light",
  currency_symbol: "₹",
  currency_code: "INR",
  terminology: FIXED_TERMINOLOGY,
};

interface ThemeContextValue {
  branding: ClientBranding;
  setBranding: React.Dispatch<React.SetStateAction<ClientBranding>>;
  cycleThemeMode: () => void;
  refreshBranding: () => Promise<void>;
  t: (key: string, fallback?: string) => string;
  formatMoney: (amount: number) => string;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [branding, setBranding] = useState<ClientBranding>(DEFAULT_BRANDING);

  const applyTokens = (b: ClientBranding) => {
    const root = document.documentElement;
    root.style.setProperty("--accent", b.accent_hex || "#0f766e");
    root.setAttribute("data-surface", b.glass_preset || "liquid-glass");
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
      meta.setAttribute("content", b.default_mode === "system" ? "light dark" : b.default_mode || "light");
    }
    document.title = `${b.app_title || "Warden"} — ${b.org_name || "Operations"}`;
  };

  const refreshBranding = async () => {
    try {
      const data = await apiFetch<Partial<ClientBranding>>("/config/branding");
      const sym = data.currency_symbol;
      const derivedCode: ClientBranding["currency_code"] =
        sym === "$" ? "USD" : sym === "£" ? "GBP" : "INR";
      setBranding((prev) => ({
        ...prev,
        ...data,
        currency_code: data.currency_code || derivedCode,
        terminology: FIXED_TERMINOLOGY,
      }));
    } catch {
      // Standalone preview mode uses local defaults
    }
  };

  useEffect(() => {
    refreshBranding();
  }, []);

  useEffect(() => {
    applyTokens(branding);
  }, [branding]);

  const cycleThemeMode = () => {
    const order: ClientBranding["default_mode"][] = ["light", "system", "dark"];
    setBranding((prev) => ({
      ...prev,
      default_mode: order[(order.indexOf(prev.default_mode) + 1) % order.length],
    }));
  };

  const t = (key: string, fallback?: string) => branding.terminology[key] || fallback || key;

  const formatMoney = (amount: number) => {
    const code = branding.currency_code || "INR";
    return new Intl.NumberFormat(code === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency: code,
      maximumFractionDigits: 0,
    }).format(amount);
  };

  return (
    <ThemeContext.Provider value={{ branding, setBranding, cycleThemeMode, refreshBranding, t, formatMoney }}>
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside <ThemeProvider>");
  return ctx;
}
