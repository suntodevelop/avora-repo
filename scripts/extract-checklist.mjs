// Read values and hyperlinks only; never evaluate workbook formulas or macros.
import ExcelJS from "exceljs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
const [input, output] = process.argv.slice(2);
if (!input || !output)
  throw new Error("Usage: extract-checklist.mjs input.xlsx output.json");
const workbook = new ExcelJS.Workbook();
await workbook.xlsx.readFile(input);
const source = {
  source: path.basename(input),
  sheets: workbook.worksheets.map((sheet) => {
    const rows = [];
    sheet.eachRow((row, number) => {
      const cells = [];
      row.eachCell((cell) => {
        if (cell.isMerged && cell.master.address !== cell.address) return;
        const value = cell.value;
        const resolved =
          value && typeof value === "object" && "formula" in value
            ? value.result
            : value;
        const text =
          resolved instanceof Date
            ? String(
                Math.round(
                  (resolved.getTime() - Date.UTC(1899, 11, 30)) / 86400000,
                ),
              )
            : typeof resolved === "boolean"
              ? resolved
                ? "1"
                : "0"
              : resolved && typeof resolved === "object"
                ? resolved.text ||
                  resolved.richText?.map((part) => part.text).join("") ||
                  ""
                : String(resolved ?? "");
        if (text || cell.hyperlink)
          cells.push({
            cell: cell.address,
            value: text,
            ...(cell.hyperlink ? { url: cell.hyperlink } : {}),
          });
      });
      if (cells.length) rows.push({ row: number, cells });
    });
    return { name: sheet.name, rows, merged: sheet.model.merges || [] };
  }),
};
await mkdir(path.dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(source, null, 2));
console.log(
  JSON.stringify(
    source.sheets.map((sheet) => ({
      name: sheet.name,
      rows: sheet.rows.length,
    })),
  ),
);
