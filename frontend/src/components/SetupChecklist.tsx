import React from "react";
import { motion } from "framer-motion";
import { Check, Compass, X } from "@phosphor-icons/react";

export interface ChecklistStep {
  id: string;
  label: string;
  done: boolean;
  onClick: () => void;
}

interface SetupChecklistProps {
  steps: ChecklistStep[];
  onDismiss: () => void;
  onStartTour: () => void;
}

export const SetupChecklist: React.FC<SetupChecklistProps> = ({ steps, onDismiss, onStartTour }) => {
  const completed = steps.filter((s) => s.done).length;
  const pct = Math.round((completed / Math.max(1, steps.length)) * 100);

  return (
    <motion.section
      className="surface-panel p-5 stack-4"
      aria-label="Getting started checklist"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      style={{ marginBottom: 20 }}
    >
      <div className="row-between">
        <div>
          <h2 className="section-title">Getting started</h2>
          <p className="section-sub tabular">
            {completed} of {steps.length} complete
          </p>
        </div>
        <div className="row-gap-2">
          <button type="button" className="btn btn-secondary btn-sm glass-interactive" onClick={onStartTour}>
            <Compass size={14} weight="duotone" aria-hidden="true" /> Take tour
          </button>
          <button type="button" className="btn btn-ghost btn-sm" aria-label="Dismiss checklist" onClick={onDismiss}>
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="fre-progress-track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <motion.div
          className="fre-progress-fill"
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ type: "spring", stiffness: 260, damping: 28 }}
        />
      </div>

      <div className="fre-checklist-grid">
        {steps.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`fre-checklist-item ${s.done ? "done" : ""}`}
            onClick={s.onClick}
          >
            <span className="fre-check-circle" aria-hidden="true">
              {s.done && <Check size={12} weight="bold" />}
            </span>
            <span>{s.label}</span>
          </button>
        ))}
      </div>
    </motion.section>
  );
};
