import React from "react";
import { motion } from "framer-motion";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface LiquidSegmentedControlProps<T extends string> {
  layoutId: string;
  ariaLabel: string;
  value: T;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
}

export function LiquidSegmentedControl<T extends string>({
  layoutId,
  ariaLabel,
  value,
  options,
  onChange,
}: LiquidSegmentedControlProps<T>) {
  return (
    <div className="tab-strip glass-container" role="tablist" aria-label={ariaLabel}>
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={selected}
            className="tab-btn glass-interactive"
            onClick={() => onChange(opt.value)}
          >
            {selected && (
              <motion.span
                layoutId={layoutId}
                className="tab-glass-thumb"
                transition={{ type: "spring", stiffness: 460, damping: 34, mass: 0.7 }}
                aria-hidden="true"
              />
            )}
            <span className="tab-btn-label">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
