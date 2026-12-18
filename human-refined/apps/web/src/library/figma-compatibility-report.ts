import type { FigmaCompatibilityIssue, FigmaCompatibilityReport } from "../../../../packages/design-core/types/figma-compatibility";

export const figmaReportCategories = {
  unsupported: "Unsupported properties",
  conversion: "Lossy conversions",
  missing: "Missing resources",
  information: "Information",
} as const;

type Category = keyof typeof figmaReportCategories;

export interface FigmaIssueGroup {
  key: string;
  property: string;
  message: string;
  entries: FigmaCompatibilityIssue[];
}

// The import transport records severity and properties. These warning properties
// describe a replacement or a partial conversion in the existing importer.
const conversionProperties = new Set([
  "fillPaints", "fillPaints.transform", "fillPaints.stops", "fillPaints.type",
  "strokePaints", "strokePaints.type", "strokeAlign", "dashPattern",
  "effects", "rectangleCornerRadiiIndependent", "cornerRadius",
  "stackMode", "stackAlignment", "stateGroupPropertyValueOrders", "transform", "blendMode",
  "fillPaints.position", "fillPaints.image", "symbolData", "symbolData.uniformScaleFactor",
  "count", "type", "constraints", "prototypeInteractions.actions", "prototypeInteractions.transitionType",
  "imageFormat",
]);

function compatibilityCategory(issue: FigmaCompatibilityIssue): Category {
  if (issue.severity === "info") return "information";
  if (issue.property === "fontName" && /\bmissing\b/u.test(issue.message)) return "missing";
  if (conversionProperties.has(issue.property) ||
    (issue.property === "mask" && issue.message.startsWith("Only the first"))) return "conversion";
  return "unsupported";
}

export function projectFigmaCompatibilityReport(report: FigmaCompatibilityReport | null) {
  const groups = {
    unsupported: new Map<string, FigmaIssueGroup>(),
    conversion: new Map<string, FigmaIssueGroup>(),
    missing: new Map<string, FigmaIssueGroup>(),
    information: new Map<string, FigmaIssueGroup>(),
  };
  const counts = { unsupported: 0, conversion: 0, missing: 0, information: 0 };
  const issues = (report?.issues ?? []).map((issue) => {
    const category = compatibilityCategory(issue);
    const key = JSON.stringify([issue.property, issue.message]);
    const bucket = groups[category];
    let group = bucket.get(key);
    if (group === undefined) {
      group = { key, property: issue.property, message: issue.message, entries: [] };
      bucket.set(key, group);
    }
    group.entries.push(issue);
    counts[category]++;
    return { ...issue, category };
  });

  const categories = (Object.keys(figmaReportCategories) as Category[]).map((id) => ({
    id,
    label: figmaReportCategories[id],
    count: counts[id],
    groups: [...groups[id].values()].sort((first, second) =>
      second.entries.length - first.entries.length || first.property.localeCompare(second.property)),
  }));
  return {
    categories,
    summary: { total: issues.length, warnings: issues.length - counts.information, informational: counts.information, categories: counts },
    issues,
  };
}

export function serializeFigmaCompatibilityReport(report: FigmaCompatibilityReport): string {
  const { summary, issues } = projectFigmaCompatibilityReport(report);
  return JSON.stringify({ ...report, summary, issues }, null, 2);
}
