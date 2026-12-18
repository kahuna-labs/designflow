import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useState } from "react";
import {
  Accordion, AccordionDetails, AccordionSummary, Button, Dialog, DialogActions, DialogContent, DialogTitle,
  Stack, SvgIcon, Table, TableBody, TableCell, TableHead, TablePagination, TableRow, Typography,
} from "@mui/material";
import { installGoogleFamily, loadGoogleCatalog } from "../data/api/font-library-interface";
import { downloadBlob } from "../editor/export/artifact-download-adapter";
import { normalizedFontFamily, type InstalledFontFamily } from "../../../../packages/design-core/typography/font-catalog";
import type { FigmaCompatibilityReport } from "../../../../packages/design-core/types/figma-compatibility";
import {
  projectFigmaCompatibilityReport, serializeFigmaCompatibilityReport, type FigmaIssueGroup,
} from "./figma-compatibility-report";

const layersPerPage = 50;
const expandIcon = <SvgIcon fontSize="small"><path d="m7 10 5 5 5-5z" /></SvgIcon>;
const entryCount = (count: number, singular: string, plural = `${singular}s`) =>
  `${count.toLocaleString()} ${count === 1 ? singular : plural}`;

function AffectedLayers({ group }: { group: FigmaIssueGroup }): React.JSX.Element {
  const [page, setPage] = useState(0);
  const start = page * layersPerPage;
  return <>
    <Table size="small" aria-label={`Affected Figma layers for ${group.property}`}>
      <TableHead><TableRow><TableCell>Layer</TableCell><TableCell>Figma layer ID</TableCell></TableRow></TableHead>
      <TableBody>{group.entries.slice(start, start + layersPerPage).map((issue, index) => (
        <TableRow key={start + index}>
          <TableCell sx={{ overflowWrap: "anywhere" }}>{issue.layerName}</TableCell>
          <TableCell sx={{ overflowWrap: "anywhere" }}>{issue.sourceLayerId}</TableCell>
        </TableRow>
      ))}</TableBody>
    </Table>
    {group.entries.length > layersPerPage && <TablePagination component="div" count={group.entries.length}
      rowsPerPage={layersPerPage} rowsPerPageOptions={[layersPerPage]} page={page}
      onPageChange={(_event, next) => setPage(next)} />}
  </>;
}

export function FigmaCompatibilityDialog({ report, open, onClose }: {
  report: FigmaCompatibilityReport | null;
  open: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const reportId = useId();
  const [expandedCategory, setExpandedCategory] = useState<string>();
  const [expandedIssue, setExpandedIssue] = useState<string>();
  const [installedNames, setInstalledNames] = useState<string[]>([]);
  const [installing, setInstalling] = useState(false);
  const [fontError, setFontError] = useState<string>();
  const { categories, summary } = useMemo(() => projectFigmaCompatibilityReport(report), [report]);
  const queryClient = useQueryClient();
  const catalog = useQuery({ queryKey: ["google-font-catalog"], queryFn: loadGoogleCatalog,
    enabled: open && Boolean(report?.missingFonts?.length), staleTime: Infinity });
  const installable = (report?.missingFonts ?? []).flatMap((name) => {
    const key = normalizedFontFamily(name);
    const entry = catalog.data?.families.find((font) => font.id === key || normalizedFontFamily(font.name) === key);
    return entry && !installedNames.includes(name) ? [{ name, entry }] : [];
  });

  async function installMissingFonts() {
    setInstalling(true);
    setFontError(undefined);
    try {
      for (const { name, entry } of installable) {
        const font = await installGoogleFamily(entry.id);
        setInstalledNames((current) => [...current, name]);
        queryClient.setQueryData<InstalledFontFamily[]>(["installed-fonts"], (current) => [...(current ?? []).filter((item) => item.id !== font.id), font]);
      }
    } catch (error) {
      setFontError(error instanceof Error ? error.message : String(error));
    } finally { setInstalling(false); }
  }

  useEffect(() => {
    setExpandedCategory(undefined);
    setExpandedIssue(undefined);
  }, [report]);

  return <Dialog open={open && report !== null} onClose={onClose} fullWidth maxWidth="md" aria-labelledby="figma-compatibility-title">
    <DialogTitle id="figma-compatibility-title">Figma import compatibility</DialogTitle>
    <DialogContent dividers>
      <Stack spacing={1.5}>
        <Typography variant="body2">
          {entryCount(summary.total, "entry", "entries")} · {entryCount(summary.warnings, "warning")} · {entryCount(summary.informational, "informational entry", "informational entries")}
        </Typography>
        {installable.length > 0 && <Stack direction="row" spacing={1} alignItems="center">
          <Button size="small" variant="outlined" disabled={installing} onClick={() => void installMissingFonts()}>
            {installing ? "Installing…" : "Install missing Google Fonts"}
          </Button>
          <Typography variant="body2">{installable.map(({ name }) => name).join(", ")}</Typography>
        </Stack>}
        {fontError && <Typography color="error" role="alert">{fontError}</Typography>}
        <Stack>
          {categories.filter((category) => category.count > 0).map((category) => (
            <Accordion key={category.id} disableGutters expanded={expandedCategory === category.id}
              onChange={(_, expanded) => {
                setExpandedCategory(expanded ? category.id : undefined);
                setExpandedIssue(undefined);
              }}
              slotProps={{ transition: { unmountOnExit: true } }}>
              <AccordionSummary expandIcon={expandIcon}
                id={`${reportId}-${category.id}-summary`} aria-controls={`${reportId}-${category.id}`}>
                <Stack component="span" direction="row" justifyContent="space-between" alignItems="center" spacing={2} sx={{ width: "100%", pr: 1 }}>
                  <Typography component="span" variant="subtitle2">{category.label}</Typography>
                  <Typography component="span" variant="body2" color="text.secondary">{entryCount(category.count, "occurrence")}</Typography>
                </Stack>
              </AccordionSummary>
              <AccordionDetails>
                {category.groups.map((group, index) => (
                  <Accordion key={group.key} disableGutters elevation={0} expanded={expandedIssue === group.key}
                    onChange={(_, expanded) => setExpandedIssue(expanded ? group.key : undefined)}
                    slotProps={{ transition: { unmountOnExit: true } }}>
                    <AccordionSummary expandIcon={expandIcon}
                      id={`${reportId}-${category.id}-${index}-summary`} aria-controls={`${reportId}-${category.id}-${index}`}>
                      <Stack component="span" direction="row" alignItems="flex-start" justifyContent="space-between" spacing={2} sx={{ width: "100%", pr: 1 }}>
                        <Stack component="span" sx={{ overflowWrap: "anywhere" }}>
                          <Typography component="span" variant="subtitle2">{group.property}</Typography>
                          <Typography component="span" variant="body2" color="text.secondary">{group.message}</Typography>
                        </Stack>
                        <Typography component="span" variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>
                          {entryCount(group.entries.length, "occurrence")}
                        </Typography>
                      </Stack>
                    </AccordionSummary>
                    <AccordionDetails><AffectedLayers group={group} /></AccordionDetails>
                  </Accordion>
                ))}
              </AccordionDetails>
            </Accordion>
          ))}
        </Stack>
        <Typography variant="subtitle2">Supported format limits</Typography>
        {report?.limitations.map((limitation) => <Typography key={limitation} variant="body2" color="text.secondary">{limitation}</Typography>)}
      </Stack>
    </DialogContent>
    <DialogActions>
      {report !== null && <Button onClick={() => {
        const reportJson = serializeFigmaCompatibilityReport(report);
        downloadBlob(new Blob([reportJson], { type: "application/json" }), "figma-compatibility-report.json");
      }}>Download full report</Button>}
      <Button onClick={onClose}>Close</Button>
    </DialogActions>
  </Dialog>;
}
