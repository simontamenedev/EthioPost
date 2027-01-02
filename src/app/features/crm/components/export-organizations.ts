/** Export helpers. The libraries load only when someone exports, so the page stays light.
 *  Install once:  npm i exceljs jspdf jspdf-autotable */
export type ExportFormat = "xlsx" | "pdf" | "csv";
export type ExportData = { headers: string[]; rows: (string | number)[][] };

const fileName = (ext: string) => `partnerships-${new Date().toLocaleDateString("en-CA")}.${ext}`;

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function toExcel({ headers, rows }: ExportData) {
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Partnerships", { views: [{ state: "frozen", xSplit: 2, ySplit: 1 }] });
  sheet.columns = headers.map((header, i) => ({ header, width: i === 0 ? 8 : 24 }));
  sheet.addRows(rows);
  sheet.eachRow((row) => { row.alignment = { wrapText: true, vertical: "top" }; });
  const head = sheet.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2C317B" } };
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
  download(new Blob([await book.xlsx.writeBuffer()]), fileName("xlsx"));
}

async function toPdf({ headers, rows }: ExportData) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a3" });
  doc.setFontSize(14);
  doc.text("Partnerships", 24, 30);
  autoTable(doc, {
    head: [headers],
    body: rows.map((r) => r.map(String)),
    startY: 42,
    margin: { left: 24, right: 24 },
    styles: { fontSize: 6, cellPadding: 2, overflow: "linebreak" },
    headStyles: { fillColor: [44, 49, 123] },
  });
  doc.save(fileName("pdf"));
}

function toCsv({ headers, rows }: ExportData) {
  const cell = (v: string | number) => {
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop Excel running text as a formula
    return `"${s.replace(/"/g, '""')}"`;
  };
  const text = [headers, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  download(new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8" }), fileName("csv"));
}

export async function exportOrganizations(format: ExportFormat, data: ExportData) {
  if (format === "xlsx") await toExcel(data);
  else if (format === "pdf") await toPdf(data);
  else toCsv(data);
}
