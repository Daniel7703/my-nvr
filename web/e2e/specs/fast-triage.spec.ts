/**
 * Review fast behavior triage display tests.
 *
 * The fast triage result is independent of the full GenAI summary and must
 * never change Review severity. Each status gets its own chip and dialog
 * state so a timeout or failure cannot masquerade as a successful check.
 */

import { test, expect } from "../fixtures/frigate-test";
import { ReviewPage } from "../pages/review.page";

const NOW = Date.now() / 1000;

const baseData = {
  audio: [],
  detections: ["person-1"],
  objects: ["person"],
  sub_labels: [],
  significant_motion_areas: [],
  zones: ["front_yard"],
  person_count: 1,
  person_zones: ["front_yard"],
};

const successBehaviors = {
  possible_fall: {
    detected: false,
    confidence: 0.05,
    evidence: "No fall visible.",
  },
  possible_fight: {
    detected: true,
    confidence: 0.72,
    evidence: "Two people make repeated fast contact.",
  },
  possible_climb: {
    detected: false,
    confidence: 0.05,
    evidence: "No fence interaction visible.",
  },
  possible_fare_evasion: {
    detected: false,
    confidence: 0.05,
    evidence: "No fare gate visible.",
  },
};

const fareEvasionBehaviors = {
  possible_fall: {
    detected: false,
    confidence: 0.05,
    evidence: "No fall visible.",
  },
  possible_fight: {
    detected: false,
    confidence: 0.05,
    evidence: "No physical contact visible.",
  },
  possible_climb: {
    detected: false,
    confidence: 0.05,
    evidence: "No fence interaction visible.",
  },
  possible_fare_evasion: {
    detected: true,
    confidence: 0.81,
    evidence:
      "A person follows another through the gate without validating a ticket.",
  },
};

const noBehaviorBehaviors = {
  possible_fall: {
    detected: false,
    confidence: 0.05,
    evidence: "No fall visible.",
  },
  possible_fight: {
    detected: false,
    confidence: 0.08,
    evidence: "No physical contact visible.",
  },
  possible_climb: {
    detected: false,
    confidence: 0.05,
    evidence: "No fence interaction visible.",
  },
  possible_fare_evasion: {
    detected: false,
    confidence: 0.05,
    evidence: "No fare gate visible.",
  },
};

type FastTriageStatus =
  "success" | "timeout" | "failed" | "unavailable" | "skipped";

type Scenario = {
  title: string;
  status: FastTriageStatus;
  needsReview: boolean;
  result: Record<string, unknown>;
  expectedText: string[];
};

const scenarios: Scenario[] = [
  {
    title: "success with a possible behavior needs review",
    status: "success",
    needsReview: true,
    result: {
      status: "success",
      source: "preview",
      generated_at: NOW,
      elapsed_ms: 7200,
      frames: 5,
      needs_review: true,
      behaviors: successBehaviors,
      summary: "Possible fight, needs human review.",
      reason: null,
    },
    expectedText: [
      "Possible behavior, needs human review.",
      "Possible fight",
      "Two people make repeated fast contact.",
      "Possible fight, needs human review.",
    ],
  },
  {
    title: "success with possible fare evasion needs review",
    status: "success",
    needsReview: true,
    result: {
      status: "success",
      source: "preview",
      generated_at: NOW,
      elapsed_ms: 6900,
      frames: 5,
      needs_review: true,
      behaviors: fareEvasionBehaviors,
      summary: "Possible fare evasion, needs human review.",
      reason: null,
    },
    expectedText: [
      "Possible behavior, needs human review.",
      "Possible fare evasion",
      "A person follows another through the gate without validating a ticket.",
      "Possible fare evasion, needs human review.",
    ],
  },
  {
    title: "success without a possible behavior is not a confirmation",
    status: "success",
    needsReview: false,
    result: {
      status: "success",
      source: "preview",
      generated_at: NOW,
      elapsed_ms: 6100,
      frames: 4,
      needs_review: false,
      behaviors: noBehaviorBehaviors,
      summary: "No suspicious behavior observed.",
      reason: null,
    },
    expectedText: [
      "No suspicious behavior was found. This is not a confirmation that nothing happened.",
      "No suspicious behavior observed.",
    ],
  },
  {
    title: "timeout keeps the review unchanged",
    status: "timeout",
    needsReview: false,
    result: {
      status: "timeout",
      source: "preview",
      generated_at: NOW,
      elapsed_ms: 12000,
      frames: 0,
      needs_review: false,
      summary: null,
      reason: "deadline_exceeded",
    },
    expectedText: [
      "Timed out",
      "Fast triage did not finish in time. The review is unchanged.",
      "The fast triage time budget was exhausted before the model could respond.",
    ],
  },
  {
    title: "failure keeps the review unchanged",
    status: "failed",
    needsReview: false,
    result: {
      status: "failed",
      source: "preview",
      generated_at: NOW,
      elapsed_ms: 4300,
      frames: 4,
      needs_review: false,
      summary: null,
      reason: "model_error",
    },
    expectedText: [
      "Failed",
      "Fast triage could not complete. The review is unchanged.",
      "The model request failed.",
    ],
  },
  {
    title: "unavailable explains the missing model",
    status: "unavailable",
    needsReview: false,
    result: {
      status: "unavailable",
      source: "preview",
      generated_at: NOW,
      elapsed_ms: 0,
      frames: 0,
      needs_review: false,
      summary: null,
      reason: "no_descriptions_model",
    },
    expectedText: [
      "Unavailable",
      "Fast triage is enabled but no descriptions model is available.",
      "No descriptions model is configured for this camera.",
    ],
  },
  {
    title: "skipped explains the missing preview frames",
    status: "skipped",
    needsReview: false,
    result: {
      status: "skipped",
      source: "preview",
      generated_at: NOW,
      elapsed_ms: 4000,
      frames: 3,
      needs_review: false,
      summary: null,
      reason: "insufficient_frames",
    },
    expectedText: [
      "Skipped",
      "Fast triage was skipped because there were not enough preview frames.",
      "Not enough preview frames were available within the wait window.",
    ],
  },
];

const reviews = scenarios.map((scenario, index) => ({
  id: `fast-triage-${scenario.status}-${scenario.needsReview ? "needs" : "clear"}-${index}`,
  camera: "front_door",
  start_time: NOW - 600 - index * 300,
  end_time: NOW - 580 - index * 300,
  has_been_reviewed: false,
  severity: "alert",
  thumb_path: `/clips/front_door/fast-triage-${index}-thumb.jpg`,
  data: {
    ...baseData,
    fast_triage: scenario.result,
  },
}));

test.describe("Review fast behavior triage @high @mobile", () => {
  test.beforeEach(async ({ frigateApp }) => {
    await frigateApp.page.route(/\/api\/review(\?|$)/, (route) =>
      route.fulfill({ json: reviews }),
    );
    await frigateApp.page.route(/\/api\/review\/summary/, (route) =>
      route.fulfill({
        json: {
          last24Hours: {
            reviewed_alert: 0,
            reviewed_detection: 0,
            total_alert: reviews.length,
            total_detection: 0,
          },
        },
      }),
    );
  });

  for (const scenario of scenarios) {
    test(scenario.title, async ({ frigateApp }) => {
      const reviewPage = new ReviewPage(frigateApp.page, !frigateApp.isMobile);
      const reviewRecord = reviews[scenarios.indexOf(scenario)];
      await frigateApp.goto("/review");
      await expect(reviewPage.reviewItems).toHaveCount(reviews.length, {
        timeout: 10_000,
      });

      const item = frigateApp.page.locator(
        `.review-item[data-start="${reviewRecord.start_time}"]`,
      );
      const chip = item.getByTestId("fast-triage-chip");

      // A fast triage result never changes alert severity or review counts.
      await expect(reviewPage.alertsTab).toContainText(String(reviews.length));
      await expect(reviewPage.detectionsTab).toContainText(/0/);
      await expect(chip).toBeVisible();
      await chip.click();

      const dialog = frigateApp.page.getByTestId("fast-triage-dialog");
      await expect(dialog).toBeVisible();

      for (const text of scenario.expectedText) {
        await expect(dialog.getByText(text, { exact: true })).toBeVisible();
      }

      // Results are hints, not identity claims or confirmed events.
      await expect(dialog).not.toContainText(
        /identified person|person identified|confirmed (fall|fight|climb|fare evasion)/i,
      );
      await expect(
        dialog.getByText(
          "This is an early hint, not a confirmed event. It does not change alert severity, and the full summary still runs when the review ends.",
          { exact: true },
        ),
      ).toBeVisible();

      await expect(item.locator(".review-item-ring")).toBeVisible();
      await expect(reviewPage.alertsTab).toContainText(String(reviews.length));
      await expect(reviewPage.detectionsTab).toContainText(/0/);
      await expect(chip).toHaveAttribute("data-status", scenario.status);
    });
  }
});
