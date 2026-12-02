/** Prepare several recipients without overwriting a different existing message or sending anything. */
export async function prepareShareDrafts(
  ids: readonly string[],
  message: string,
  read: (id: string) => Promise<string>,
  write: (id: string, text: string) => Promise<void | boolean>,
) {
  const prepared: string[] = [],
    conflicts: string[] = [];
  for (const id of new Set(ids)) {
    const existing = await read(id);
    if (existing && existing !== message) {
      conflicts.push(id);
      continue;
    }
    if (!existing && (await write(id, message)) === false) {
      conflicts.push(id);
      continue;
    }
    prepared.push(id);
  }
  return { prepared, conflicts };
}
