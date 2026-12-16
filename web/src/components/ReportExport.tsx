import { getLocale, t as tr } from "../i18n";
import { findSecrets } from "../../../server/src/shared";
import { exportFileName, maskSecrets, printableHtml } from "../lib/chatexport";
import { renderMarkdown } from "../lib/markdown";
import { downloadText, reportFileName, reportMarkdown, type ExportableReport } from "../lib/reportexport";
import { useStore } from "../store";

/** L156: « Exporter en Markdown » and « … en PDF » (the browser's print box) for the research report on screen. */
export function ReportExport({ report, fr }: { report: ExportableReport; fr: boolean }) {
  return <ExportActions title={report.brief.subject} filename={() => reportFileName(report, "md")}
    markdown={() => reportMarkdown(report, fr, t => findSecrets(t))} />;
}

/** Export this message, even if a newer research pass has since replaced the report.
 * Keep the file in the user's browser instead of storing a copy on a shared desktop. */
export function ChatReportExport({ text }: { text: string }) {
  const title = maskSecrets(text.split("\n", 1)[0].slice(0, 100), t => findSecrets(t));
  return <ExportActions title={title} filename={() => exportFileName("Sklubot", Date.now(), "md")}
    markdown={() => "# " + maskSecrets(text, t => findSecrets(t)) + "\n"} />;
}

function ExportActions({ title, filename, markdown }: { title: string; filename: () => string; markdown: () => string }) {
  return (
    <div className="studio-actions report-export">
      <button type="button" className="btn btn-small" onClick={() => downloadText(filename(), markdown(), "text/markdown;charset=utf-8")}>
        {tr("research.exportAsMarkdown")}
      </button>
      <button type="button" className="btn btn-small" onClick={() => {
        const w = window.open("", "_blank");
        if (!w) { useStore.getState().showToast(tr("research.windowWasBlockedAllow")); return; }
        w.document.open(); w.document.write(printableHtml(title, renderMarkdown(markdown()), getLocale())); w.document.close();
        w.focus(); setTimeout(() => w.print(), 300);
      }}>
        {tr("research.exportAsPdf")}
      </button>
    </div>
  );
}
