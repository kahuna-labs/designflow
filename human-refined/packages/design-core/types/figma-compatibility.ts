export interface FigmaCompatibilityIssue {
  sourceLayerId: string;
  layerName: string;
  property: string;
  message: string;
  severity: "info" | "warning";
}

export interface FigmaCompatibilityReport {
  format: "fig";
  issues: FigmaCompatibilityIssue[];
  limitations: string[];
  missingFonts?: string[];
}
