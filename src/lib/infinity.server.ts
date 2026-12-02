/**
 * Start Infinity board sync (server-only).
 *
 * Attribute IDs differ per board, so we discover the board's attributes at
 * call time and match them to our form fields by name.
 */

const BASE = "https://app.startinfinity.com/api/v2";

export const INFINITY_WORKSPACE_ID = "69617";
export const INFINITY_BOARD_ID = "Y8aFQiUTBSY";
export const INFINITY_FOLDER_ID = "B1GvTa4nmhW";

export interface InfinityEventInput {
  title: string;
  type: string;
  speaker?: string | undefined;
  date: string;
  description?: string | undefined;
  url?: string | undefined;
}

interface Attribute {
  id: string;
  name: string;
  type: string;
}

const headers = (token: string) => ({
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json",
  Accept: "application/json",
});

/** Try the known workspace-scoped board path first, then discovery fallbacks. */
async function boardPaths(token: string): Promise<string[]> {
  const paths = [
    `${BASE}/workspaces/${INFINITY_WORKSPACE_ID}/boards/${INFINITY_BOARD_ID}`,
    `${BASE}/boards/${INFINITY_BOARD_ID}`,
  ];
  try {
    const res = await fetch(`${BASE}/workspaces`, { headers: headers(token) });
    if (res.ok) {
      const json = (await res.json()) as { data?: Array<{ id: string }> };
      for (const ws of json.data ?? []) {
        if (ws.id === INFINITY_WORKSPACE_ID) continue;
        paths.push(`${BASE}/workspaces/${ws.id}/boards/${INFINITY_BOARD_ID}`);
      }
    }
  } catch {
    // Workspace listing is only used as a fallback.
  }
  return paths;
}

async function loadAttributes(token: string) {
  for (const path of await boardPaths(token)) {
    const res = await fetch(`${path}/attributes`, { headers: headers(token) });
    if (!res.ok) continue;
    const json = (await res.json()) as { data?: Attribute[] };
    if (json.data?.length) return { path, attributes: json.data };
  }
  throw new Error("Could not read the Start Infinity board attributes.");
}

const pick = (attributes: Attribute[], patterns: RegExp[], types?: string[]) =>
  attributes.find(
    (a) =>
      patterns.some((p) => p.test(a.name ?? "")) &&
      (!types || types.includes(a.type)),
  );

/** Map a select/label attribute's option label to its option id when possible. */
const optionValue = (attribute: Attribute & { settings?: unknown }, label: string) => {
  const settings = attribute.settings as
    | {
        values?: Array<{ id: string; label?: string; name?: string }>;
        labels?: Array<{ id: string; label?: string; name?: string }>;
      }
    | undefined;
  const options = settings?.labels ?? settings?.values ?? [];
  const match = options.find(
    (v) => (v.label ?? v.name ?? "").toLowerCase() === label.toLowerCase(),
  );
  return match ? [match.id] : [label];
};

export async function createInfinityEvent(input: InfinityEventInput) {
  const token = process.env["STARTINFINITY_API_TOKEN"];
  if (!token) throw new Error("Start Infinity API token is not configured.");

  const { path, attributes } = await loadAttributes(token);

  const map: Array<[Attribute | undefined, unknown]> = [
    [
      pick(attributes, [/topic/i, /title/i, /^name$/i], ["text", "longtext"]),
      input.title,
    ],
    [pick(attributes, [/type/i, /category/i]), input.type],
    [pick(attributes, [/speaker/i, /presenter/i, /host/i]), input.speaker ?? ""],
    [pick(attributes, [/date/i], ["date", "datetime"]), input.date],
    [
      pick(attributes, [/description/i], ["text", "longtext"]) ??
        pick(attributes, [/notes?/i, /details/i], ["text", "longtext"]),
      input.description ?? "",
    ],
    [pick(attributes, [/link/i, /url/i, /destination/i], ["links", "text"]), input.url ?? ""],
  ];

  const used = new Set<string>();
  const values: Array<{ attribute_id: string; data: unknown }> = [];
  for (const [attribute, raw] of map) {
    if (!attribute || used.has(attribute.id)) continue;
    if (raw === "" || raw === undefined || raw === null) continue;
    used.add(attribute.id);
    values.push({
      attribute_id: attribute.id,
      data:
        attribute.type === "select" || attribute.type === "label"
          ? optionValue(attribute, String(raw))
          : raw,
    });
  }

  const res = await fetch(`${path}/items`, {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify({ folder_id: INFINITY_FOLDER_ID, values }),
  });

  if (!res.ok) {
    const errorText = await res.text();
    console.error("[infinity] create item failed", res.status, errorText.slice(0, 1000));
    throw new Error(`Status ${res.status}: ${errorText.slice(0, 1000)}`);
  }

  const created = (await res.json()) as { data?: { id?: string } };
  return { id: created.data?.id ?? null };
}
