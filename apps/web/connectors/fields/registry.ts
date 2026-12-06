import type { ComponentType } from "react";
import { LabelFields } from "../google/gmail/LabelFields";
import { SheetRowFields } from "../google/sheets/RowFields";
export type FieldWidgetProps = {
  metadata: Record<string, string>;
  onChange: (metadata: Record<string, string>) => void;
};
export const fieldWidgets: Readonly<
  Record<string, ComponentType<FieldWidgetProps>>
> = { "gmail-labels": LabelFields, "sheets-row": SheetRowFields };
