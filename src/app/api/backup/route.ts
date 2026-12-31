// GET = download full backup (JSON). POST (multipart: file + confirm=RESTORE) = restore. Super Admin with backup.manage only.
import { api, fileResponse } from "@/lib/api";
import { audit } from "@/lib/audit";
import { makeBackup, restoreBackup } from "@/lib/backup";
import { HttpError } from "@/lib/util";

export const GET = api("backup.manage", async (ctx) => {
  if (ctx.user.role !== "SUPER_ADMIN") throw new HttpError(403, "Only Super Admin can take a full backup");
  const data = await makeBackup();
  await audit(ctx, "BACKUP", "Database", null, { counts: data.counts });
  const day = new Date().toISOString().slice(0, 10);
  return fileResponse(JSON.stringify(data), `rks-hr-backup-${day}.json`, "application/json");
});

export const POST = api("backup.manage", async (ctx) => {
  if (ctx.user.role !== "SUPER_ADMIN") throw new HttpError(403, "Only Super Admin can restore");
  const form = await ctx.req.formData();
  if (form.get("confirm") !== "RESTORE") throw new HttpError(400, 'Type RESTORE to confirm');
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "Choose a backup file");
  let json: unknown;
  try {
    json = JSON.parse(await file.text());
  } catch {
    throw new HttpError(400, "File is not valid JSON");
  }
  const r = await restoreBackup(json);
  await audit(ctx, "RESTORE", "Database", null, { file: file.name, safetyBackup: r.safety });
  return r;
});
