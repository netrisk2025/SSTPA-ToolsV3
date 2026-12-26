import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, type ReportRequest } from "@/api/client";
import { useCapabilities, useReportTypes } from "@/api/queries";
import { getToolManifest } from "@/domain/manifests";
import { ToolShell } from "@/components/shell/ToolShell";
import { Badge, Button, Checkbox, EmptyState } from "@/components/ui/Primitives";
import { errorText, fileName, Loading, saveBlob, useModelDock, type ToolProps } from "../assets/toolkit";
import { printReport, styledReport } from "./reportDocument";
import "./reports.css";

const manifest = getToolManifest("reports")!;
/** Reports whose scope the SoI model text covers (§6.5.3.9). */
const WITH_APPENDIX = new Set(["system-description", "system-specification"]);
/** The core reports of §6.5.3 lead; the Controls Tool suite follows in Backend order. */
const CORE = ["system-description", "system-specification", "gap-analysis", "controls-list", "srtm", "rmf"];
const rank = (id: string) => (CORE.includes(id) ? CORE.indexOf(id) : CORE.length);
const DOWNLOADS = [
  { format: "md", label: "Markdown (.md)" },
  { format: "txt", label: "Plain Text (.txt)" },
  { format: "docx", label: "Word (.docx)" },
  { format: "html", label: "HTML (.html)" },
] as const;

export function ReportsTool(props: ToolProps) {
  if (!props.context.soiHID) return <EmptyState title="Select a System of Interest" />;
  return <Reports key={props.context.soiHID} {...props} />;
}

function Reports({ context }: ToolProps) {
  const { soiHID, user } = context;
  const types = useReportTypes();
  const features = useCapabilities().data?.features;
  const canTranslate = features?.["model.translate.read"] ?? false;
  const [chosen, setChosen] = useState<string | null>(context.launchMode ?? null);
  const [appendix, setAppendix] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reports = [...(types.data ?? [])].sort((a, b) => rank(a.id) - rank(b.id));
  const report = reports.find((item) => item.id === chosen) ?? reports[0];
  const hasAppendix = report !== undefined && WITH_APPENDIX.has(report.id);
  const request = { soiHID, reportType: report?.id ?? "", includeModelAppendix: appendix && hasAppendix && canTranslate };
  const generate = (format: ReportRequest["format"]) => api.reports.generate({ ...request, format });

  const preview = useQuery({
    queryKey: ["reports", "preview", request, user.uuid],
    queryFn: async () => styledReport(await (await generate("html")).text()),
    enabled: report !== undefined,
  });
  const dock = useModelDock({ slug: "reports", context, selection: [], staging: false });

  const download = async (format: ReportRequest["format"]) => {
    setDownloading(format);
    setError(null);
    try {
      const name = fileName(soiHID, request.reportType, format);
      if (format === "html") saveBlob(new Blob([styledReport(await (await generate("html")).text())], { type: "text/html" }), name);
      else saveBlob(await generate(format), name);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setDownloading(null);
    }
  };

  return (
    <ToolShell
      manifest={manifest}
      context={context}
      error={error}
      actions={{
        exports: DOWNLOADS.map(({ format, label }) => ({ id: format, label, disabled: !report || downloading !== null, onRun: () => void download(format) })),
      }}
      toolbar={
        <Button size="sm" disabled={!preview.data} onClick={() => preview.data && printReport(preview.data)}>
          Print / PDF
        </Button>
      }
      {...dock}
    >
      <div className="tk-columns">
        <nav className="tk-list" aria-label="Reports">
          <ul>
            {reports.map((item) => (
              <li key={item.id}>
                <button type="button" className="tk-item" aria-current={item.id === report?.id || undefined} onClick={() => setChosen(item.id)}>
                  <span>{item.name}</span>
                </button>
              </li>
            ))}
          </ul>
          {!types.data && <Loading error={types.error} />}
        </nav>
        <div className="tk-main">
          <div className="tk-bar">
            <Checkbox
              label="Include SysML 2.0 / KerML 1.0 Model Appendix"
              checked={request.includeModelAppendix}
              disabled={!hasAppendix || !canTranslate}
              title={!hasAppendix ? "Available for System Description and System Specification" : canTranslate ? undefined : "The Backend does not provide model translation"}
              onChange={setAppendix}
            />
            <span className="ui-spacer" />
            {DOWNLOADS.slice(0, 3).map(({ format }) => (
              <Button key={format} size="sm" disabled={!report || downloading !== null} busy={downloading === format} onClick={() => void download(format)}>
                {`.${format}`}
              </Button>
            ))}
            {preview.isFetching && preview.data && <Badge>Updating</Badge>}
          </div>
          {preview.data ? (
            // The sandbox has no allowances: report text comes from user-entered Core data.
            <iframe className="report-preview" title={`${report?.name} preview`} sandbox="" srcDoc={preview.data} />
          ) : (
            <Loading error={preview.error} />
          )}
        </div>
      </div>
    </ToolShell>
  );
}
