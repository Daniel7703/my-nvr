import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";
import {
  FastBehaviorFinding,
  FastTriageStatus,
  ReviewSegment,
} from "@/types/review";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { isDesktop } from "react-device-detect";
import { useTranslation } from "react-i18next";
import { LuShieldAlert } from "react-icons/lu";

const BEHAVIORS: {
  key:
    | "possible_fall"
    | "possible_fight"
    | "possible_climb"
    | "possible_fare_evasion";
  labelKey: string;
}[] = [
  { key: "possible_fall", labelKey: "behavior.fall" },
  { key: "possible_fight", labelKey: "behavior.fight" },
  { key: "possible_climb", labelKey: "behavior.climb" },
  { key: "possible_fare_evasion", labelKey: "behavior.fareEvasion" },
];

const REASON_KEYS: Record<string, string> = {
  no_descriptions_model: "reason.noDescriptionsModel",
  insufficient_frames: "reason.insufficientFrames",
  deadline_exceeded: "reason.deadlineExceeded",
  model_error: "reason.modelError",
  invalid_response: "reason.invalidResponse",
};

function statusLabelKey(status: FastTriageStatus): string {
  return `status.${status}`;
}

function StatusBadge({ status }: { status: FastTriageStatus }) {
  const { t } = useTranslation(["views/review"]);

  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-xs",
        status === "success"
          ? "bg-secondary text-primary"
          : "bg-muted text-muted-foreground",
      )}
    >
      {t(statusLabelKey(status))}
    </span>
  );
}

type FastTriageChipProps = {
  review: ReviewSegment;
};

export function FastTriageChip({ review }: FastTriageChipProps) {
  const { t } = useTranslation(["views/review"]);
  const result = review.data.fast_triage;

  if (!result) {
    return null;
  }

  const label =
    result.status === "success"
      ? result.needs_review
        ? t("chip.needsReview")
        : t("chip.noBehavior")
      : t(statusLabelKey(result.status));

  return (
    <div
      className="flex min-w-0 items-center gap-1.5 rounded bg-secondary/50 px-1.5 py-0.5 text-xs text-primary"
      data-testid="fast-triage-chip"
      data-status={result.status}
      data-needs-review={result.needs_review}
    >
      <LuShieldAlert className="size-3 shrink-0" />
      <span className="truncate">{label}</span>
    </div>
  );
}

type FastBehaviorRowProps = {
  label: string;
  finding?: FastBehaviorFinding;
};

function FastBehaviorRow({ label, finding }: FastBehaviorRowProps) {
  const { t } = useTranslation(["views/review"]);

  return (
    <div className="flex flex-col gap-1 rounded bg-secondary/40 p-2">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-medium">{label}</div>
        <div className="text-xs text-muted-foreground">
          {finding?.detected
            ? t("behavior.detected")
            : t("behavior.notDetected")}
          {finding ? ` · ${Math.round(finding.confidence * 100)}%` : ""}
        </div>
      </div>
      {finding?.evidence && (
        <div className="text-xs text-muted-foreground">{finding.evidence}</div>
      )}
    </div>
  );
}

type FastTriageDialogProps = {
  review: ReviewSegment;
  onOpen?: (open: boolean) => void;
  children: React.ReactNode;
};

export function FastTriageDialog({
  review,
  onOpen,
  children,
}: FastTriageDialogProps) {
  const { t } = useTranslation(["views/review"]);
  const [open, setOpen] = useState(false);
  const result = useMemo(() => review.data.fast_triage, [review]);
  const Overlay = isDesktop ? Dialog : Drawer;
  const Trigger = isDesktop ? DialogTrigger : DrawerTrigger;
  const Content = isDesktop ? DialogContent : DrawerContent;

  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;

  useEffect(() => {
    onOpenRef.current?.(open);
  }, [open]);

  const reasonKey = result?.reason ? REASON_KEYS[result.reason] : undefined;

  if (!result) {
    return null;
  }

  return (
    <Overlay open={open} onOpenChange={setOpen}>
      <Trigger asChild>
        <div className="min-w-0">{children}</div>
      </Trigger>
      <Content
        data-testid="fast-triage-dialog"
        className={cn(
          "gap-2",
          isDesktop
            ? "sm:rounded-lg md:rounded-2xl"
            : "mx-4 rounded-lg px-4 pb-4 md:rounded-2xl",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="text-base font-medium">{t("title")}</div>
          <StatusBadge status={result.status} />
        </div>

        {result.status === "success" && result.behaviors ? (
          <>
            <div
              className={cn(
                "rounded p-2 text-sm",
                result.needs_review
                  ? "bg-severity_alert/20 text-primary"
                  : "bg-secondary text-muted-foreground",
              )}
            >
              {result.needs_review ? t("possible") : t("noBehavior")}
            </div>
            {result.summary && (
              <div className="text-sm text-muted-foreground">
                {result.summary}
              </div>
            )}
            <div className="flex flex-col gap-2">
              {BEHAVIORS.map(({ key, labelKey }) => (
                <FastBehaviorRow
                  key={key}
                  label={t(labelKey)}
                  finding={result.behaviors?.[key]}
                />
              ))}
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-2 text-sm">
            <div className="text-muted-foreground">
              {t(`statusDescription.${result.status}`)}
            </div>
            {reasonKey && (
              <div className="text-xs text-muted-foreground">
                {t(reasonKey)}
              </div>
            )}
          </div>
        )}

        <div className="text-xs text-muted-foreground">{t("scopeNote")}</div>
        <div className="text-xs text-muted-foreground">
          {t("metadata", { frames: result.frames })}
        </div>
      </Content>
    </Overlay>
  );
}
