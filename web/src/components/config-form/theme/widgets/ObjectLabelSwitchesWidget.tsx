// Object Label Switches Widget - For selecting objects via switches
import { WidgetProps } from "@rjsf/utils";
import { SwitchesWidget } from "./SwitchesWidget";
import { FormContext } from "./SwitchesWidget";
import {
  buildObjectLabelOptions,
  getObjectLabelDisplayName,
} from "./objectLabelOptions";

// Build the list of labels for switches. Full config supplies the model
// labelmap and saved track lists; the form context supplies unsaved edits from
// the camera, global, and current objects sections.
function getObjectLabels(context: FormContext): string[] {
  if (!context) {
    return [];
  }

  return buildObjectLabelOptions({
    fullConfig: context.fullConfig,
    cameraConfig: context.fullCameraConfig,
    objectsValues: [context.cameraValue, context.globalValue, context.formData],
  });
}

export function ObjectLabelSwitchesWidget(props: WidgetProps) {
  return (
    <SwitchesWidget
      {...props}
      options={{
        ...props.options,
        getEntities: getObjectLabels,
        getDisplayLabel: getObjectLabelDisplayName,
        i18nKey: "objectLabels",
        listClassName:
          "relative max-h-none overflow-visible md:max-h-64 md:overflow-y-auto md:overscroll-contain md:scrollbar-container",
        enableSearch: true,
      }}
    />
  );
}
