import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "@phosphor-icons/react";

interface GlassDrawerProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}

export const GlassDrawer: React.FC<GlassDrawerProps> = ({ open, title, subtitle, onClose, children }) => (
  <AnimatePresence>
    {open && (
      <div style={{ position: "fixed", inset: 0, zIndex: 60, display: "flex", justifyContent: "flex-end" }}>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          style={{ position: "absolute", inset: 0, background: "rgba(15, 23, 42, 0.35)", backdropFilter: "blur(6px)" }}
        />
        <motion.div
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ type: "spring", stiffness: 360, damping: 34 }}
          className="glass-elevated"
          style={{
            position: "relative",
            width: "min(460px, 94vw)",
            height: "100%",
            padding: 24,
            overflowY: "auto",
            borderRadius: "20px 0 0 20px",
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 18 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 18 }}>{title}</h3>
              {subtitle && <p style={{ margin: "4px 0 0", fontSize: 12.5, color: "var(--text-muted)" }}>{subtitle}</p>}
            </div>
            <button className="ghost" onClick={onClose} aria-label="Close"><X size={18} /></button>
          </div>
          {children}
        </motion.div>
      </div>
    )}
  </AnimatePresence>
);
