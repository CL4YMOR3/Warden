import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, X } from "@phosphor-icons/react";

export interface TourStop {
  page: "hub" | "sites" | "employees" | "inventory" | "payroll" | "users" | "studio";
  title: string;
  body: string;
}

const TOUR_STOPS: TourStop[] = [
  {
    page: "sites",
    title: "1. Work sites and attendance",
    body: "Create geofenced sites, mark GPS or offline attendance, and approve leave or advance claims from one screen.",
  },
  {
    page: "employees",
    title: "2. Staff, KYC IDs, and shifts",
    body: "Store employee profiles, encrypted Aadhaar, PAN, and Voter IDs (masked by default with audited reveal), and night/day shifts.",
  },
  {
    page: "inventory",
    title: "3. Item master and site stock",
    body: "Define SKUs once in Item master, then issue consumables for site use, transfer between sites, and reconcile bin counts.",
  },
  {
    page: "payroll",
    title: "4. Wages, Users, and Studio",
    body: "Add custom bonuses or deductions in Wages, invite supervisors with signed links in Users, and brand your workspace in Studio.",
  },
];

interface GuidedTourProps {
  onNavigate: (page: TourStop["page"]) => void;
  onClose: () => void;
}

export const GuidedTour: React.FC<GuidedTourProps> = ({ onNavigate, onClose }) => {
  const [idx, setIdx] = useState(0);
  const current = TOUR_STOPS[idx];

  useEffect(() => {
    onNavigate(current.page);
  }, [idx, current.page]);

  return (
    <motion.aside
      className="fre-tour-card"
      aria-label="Guided workspace tour"
      initial={{ opacity: 0, y: 20, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 16, scale: 0.96 }}
      transition={{ type: "spring", stiffness: 400, damping: 32 }}
    >
      <div className="row-between" style={{ marginBottom: 8 }}>
        <span className="kpi-label tabular">
          Tour {idx + 1} of {TOUR_STOPS.length}
        </span>
        <button type="button" className="btn btn-ghost btn-sm" aria-label="Close tour" onClick={onClose}>
          <X size={15} aria-hidden="true" />
        </button>
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={current.page}
          initial={{ opacity: 0, x: 10 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -10 }}
          transition={{ duration: 0.16 }}
        >
          <h3 className="section-title" style={{ marginBottom: 4 }}>
            {current.title}
          </h3>
          <p className="secondary" style={{ fontSize: 13 }}>
            {current.body}
          </p>
        </motion.div>
      </AnimatePresence>

      <div className="row-between" style={{ marginTop: 14 }}>
        <div className="row-gap-2" aria-hidden="true">
          {TOUR_STOPS.map((s, i) => (
            <span key={s.page} className={`fre-tour-pip ${i === idx ? "active" : ""}`} />
          ))}
        </div>
        <div className="row-gap-2">
          {idx > 0 && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIdx((i) => i - 1)}>
              <ArrowLeft size={13} aria-hidden="true" /> Back
            </button>
          )}
          {idx < TOUR_STOPS.length - 1 ? (
            <button type="button" className="btn btn-primary btn-sm glass-interactive" onClick={() => setIdx((i) => i + 1)}>
              Next <ArrowRight size={13} weight="bold" aria-hidden="true" />
            </button>
          ) : (
            <button type="button" className="btn btn-primary btn-sm glass-interactive" onClick={onClose}>
              Finish
            </button>
          )}
        </div>
      </div>
    </motion.aside>
  );
};
