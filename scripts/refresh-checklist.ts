import { readFile, writeFile, copyFile, mkdir } from "node:fs/promises";
import { refreshChecklist } from "../src/lib/refresh-checklist";
import { isMock, mutateStore, readStore } from "../src/lib/db";
async function main() {
  const input = process.argv[2];
  if (!input)
    throw new Error("Usage: refresh-checklist.ts source.json [--apply]");
  const source = JSON.parse(await readFile(input, "utf8"));
  const preview = refreshChecklist(structuredClone(await readStore()), source);
  await mkdir("data/import", { recursive: true });
  await writeFile(
    "data/import/checklist-refresh-preview.json",
    JSON.stringify(preview, null, 2),
  );
  if (process.argv.includes("--apply")) {
    if (isMock()) {
      await mkdir("data/backups", { recursive: true });
      await copyFile(
        "data/mock.json",
        `data/backups/before-checklist-refresh-${Date.now()}.json`,
      );
    }
    const result = await mutateStore((store) =>
      refreshChecklist(store, source),
    );
    await writeFile(
      "data/import/checklist-refresh-result.json",
      JSON.stringify(result, null, 2),
    );
  }
  console.log(JSON.stringify(preview, null, 2));
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
