import { fileApi } from "./files";

/** После каждого подтверждённого запроса оставляет в очереди только несохранённые документы */
export async function uploadPendingCaseFiles(caseId, files, onRemaining) {
  const uploads = files.filter((file) => !file.isLink);
  const links = files.filter((file) => file.isLink);
  if (uploads.length) {
    await fileApi.uploadFile(
      caseId,
      "primary",
      uploads.map((item) => item.file ?? item),
      null,
      true,
    );
    onRemaining?.(links);
  }
  for (const [index, link] of links.entries()) {
    await fileApi.linkExistingFile(caseId, link.existingFileId, "primary");
    onRemaining?.(links.slice(index + 1));
  }
}
