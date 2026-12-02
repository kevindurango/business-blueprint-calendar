import { toast } from "sonner";
import { getDaysInMonth } from "date-fns";
import { categoryById, categoryOn, colorOn, type EventCategory } from "@/lib/events";
import { downloadBlob } from "@/lib/download";
import {
  PLANNER_COLS,
  PLANNER_WEEKDAYS,
  isoOf,
  labelStartsOn,
  monthOffset,
  type ByDate,
} from "@/lib/year-planner";

const LABEL_W = 818;
const COL = 394;
const TABLE_W = LABEL_W + COL * PLANNER_COLS;
const hex = (c: string) => c.replace("#", "").toUpperCase();

async function logoPng(url: string): Promise<{ data: Uint8Array; w: number; h: number } | null> {
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = url;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    c.getContext("2d")!.drawImage(img, 0, 0);
    const b = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), "image/png"));
    return { data: new Uint8Array(await b.arrayBuffer()), w: img.naturalWidth, h: img.naturalHeight };
  } catch {
    return null;
  }
}

/**
 * Word version of the year Wall Planner (the PDF's layout): logo, title, 12 month rows
 * of weekday-aligned days coloured by event type, multi-day labels, then the legend.
 */
export async function exportCalendarToDocx(opts: {
  title: string;
  year: number;
  byDate: ByDate;
  legend: EventCategory[];
  logoUrl: string;
  fileName: string;
}) {
  const { year, byDate } = opts;
  const { Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle,
    AlignmentType, ImageRun, PageOrientation, Packer, Document, VerticalAlign } = await import("docx");

  const border = { style: BorderStyle.SINGLE, size: 2, color: "DDDDDD" };
  const borders = { top: border, bottom: border, left: border, right: border };
  const none = { top: 0, bottom: 0, left: 20, right: 20 };
  const logo = await logoPng(opts.logoUrl);
  const ink = (light: boolean) => (light ? "FFFFFF" : "1F2A30");

  const headerRow = new TableRow({
    tableHeader: true,
    children: [
      new TableCell({ borders, width: { size: LABEL_W, type: WidthType.DXA }, children: [new Paragraph("")] }),
      ...Array.from({ length: PLANNER_COLS }, (_, i) => new TableCell({
        borders, margins: none, width: { size: COL, type: WidthType.DXA },
        children: [new Paragraph({ alignment: AlignmentType.CENTER,
          children: [new TextRun({ text: PLANNER_WEEKDAYS[i % 7].toUpperCase(), size: 9, bold: true, color: "777777" })] })],
      })),
    ],
  });

  const monthRows = Array.from({ length: 12 }, (_, m) => {
    const offset = monthOffset(year, m);
    const total = getDaysInMonth(new Date(year, m, 1));
    const label = new Date(year, m, 1).toLocaleString("en-US", { month: "short" }).toUpperCase();
    return new TableRow({
      height: { value: 640, rule: "atLeast" as never },
      cantSplit: true,
      children: [
        new TableCell({
          borders, width: { size: LABEL_W, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER,
          shading: { type: ShadingType.CLEAR, fill: "EEF3F4", color: "auto" },
          children: [new Paragraph({ children: [new TextRun({ text: label, bold: true, size: 16, color: "0F6E73" })] })],
        }),
        ...Array.from({ length: PLANNER_COLS }, (_, col) => {
          const day = col - offset + 1;
          if (day < 1 || day > total) {
            return new TableCell({ borders, margins: none, width: { size: COL, type: WidthType.DXA },
              shading: { type: ShadingType.CLEAR, fill: "F5F5F5", color: "auto" }, children: [new Paragraph("")] });
          }
          const k = isoOf(year, m, day);
          const list = byDate[k] ?? [];
          const primary = list[0] ? categoryById[categoryOn(list[0], k)] : undefined;
          const single = list.length === 1 ? colorOn(list[0], k) : undefined;
          const bands = list.length > 1 ? list : [];
          return new TableCell({
            borders, margins: none, width: { size: COL, type: WidthType.DXA },
            ...(single ? { shading: { type: ShadingType.CLEAR, fill: hex(single), color: "auto" } } : {}),
            children: [
              new Paragraph({ alignment: AlignmentType.CENTER,
                children: [new TextRun({ text: String(day), bold: true, size: 14, color: ink(single ? primary?.text === "light" : false) })] }),
              ...(single && labelStartsOn(list[0], byDate, year, m, day)
                ? [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({
                    text: list[0].short!.toUpperCase(), size: 9, bold: true, color: ink(primary?.text === "light") })] })]
                : []),
              ...bands.map((e) => {
                const cat = categoryById[categoryOn(e, k)];
                const starts = labelStartsOn(e, byDate, year, m, day);
                return new Paragraph({
                  alignment: AlignmentType.CENTER,
                  shading: { type: ShadingType.CLEAR, fill: hex(colorOn(e, k)), color: "auto" },
                  children: [new TextRun({ text: starts ? e.short!.toUpperCase() : " ", size: 9, bold: true, color: ink(cat?.text === "light") })],
                });
              }),
            ],
          });
        }),
      ],
    });
  });

  const children = [
    ...(logo ? [new Paragraph({ children: [new ImageRun({ type: "png", data: logo.data,
      transformation: { width: Math.round((logo.w / logo.h) * 26), height: 26 },
      altText: { title: "Logo", description: "Business Blueprint logo", name: "logo" } })] })] : []),
    new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: `${opts.title} ${year}`, bold: true, size: 32 })] }),
    new Table({ width: { size: TABLE_W, type: WidthType.DXA },
      columnWidths: [LABEL_W, ...Array(PLANNER_COLS).fill(COL)], rows: [headerRow, ...monthRows] }),
    new Paragraph({ spacing: { before: 160 }, children: opts.legend.flatMap((c) => [
      new TextRun({ text: "■ ", color: hex(c.color), size: 12 }),
      new TextRun({ text: `${c.label}   `, size: 12 }),
    ]) }),
  ];

  const doc = new Document({
    styles: { default: { document: { run: { font: "Arial", size: 16 } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838, orientation: PageOrientation.LANDSCAPE },
        margin: { top: 500, right: 720, bottom: 500, left: 720 } } },
      children,
    }],
  });
  downloadBlob(await Packer.toBlob(doc), opts.fileName);
  toast.success(`Downloaded ${opts.fileName}`);
}
