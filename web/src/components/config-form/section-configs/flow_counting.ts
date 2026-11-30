import type { SectionConfigOverrides } from "./types";

const flowCounting: SectionConfigOverrides = {
  base: {
    sectionDocs: "/configuration/flow_counting",
    restartRequired: [],
    fieldOrder: ["enabled", "retention_days", "lines"],
    hiddenFields: ["enabled_in_config"],
  },
  camera: {
    uiSchema: {
      lines: {
        "ui:field": "FlowLinesField",
        "ui:options": {
          label: false,
          suppressDescription: true,
        },
      },
    },
  },
};

export default flowCounting;
