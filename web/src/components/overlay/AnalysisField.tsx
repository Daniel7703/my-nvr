import { cn } from "@/lib/utils";
import React from "react";

type AnalysisFieldProps = {
  label: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  testId?: string;
};

/**
 * Shared label/value layout for GenAI analysis dialogs.
 */
export function AnalysisField({
  label,
  children,
  className,
  testId,
}: AnalysisFieldProps) {
  return (
    <div className={cn("flex flex-col gap-1", className)} data-testid={testId}>
      <div className="text-sm text-primary/40">{label}</div>
      <div className="text-sm">{children}</div>
    </div>
  );
}
