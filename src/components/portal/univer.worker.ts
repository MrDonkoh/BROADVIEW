/**
 * Background process for the Loan Management spreadsheet: all formula calculation
 * runs here so the screen stays responsive while 1,000+ loans recalculate.
 */
import { createUniver, LocaleType } from "@univerjs/presets";
import { UniverSheetsCoreWorkerPreset } from "@univerjs/preset-sheets-core/worker";

createUniver({
  locale: LocaleType.EN_US,
  presets: [UniverSheetsCoreWorkerPreset()],
});
