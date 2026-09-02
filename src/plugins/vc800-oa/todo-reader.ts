import type { Locator, Page } from "playwright";

const ROW_SELECTOR = ".scroll_content.notice_list .item.item-msg";

export type TodoItem = {
  id?: string;
  /** The complete text shown by the OA row. Kept only in ignored local evidence. */
  summary: string;
  initiator?: string;
  status?: string;
  priority?: string;
  title?: string;
  occurredAt?: string;
  parseConfidence: "structured" | "partial";
};

export type TodoReadResult = {
  loadedCount: number;
  items: TodoItem[];
};

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * The current VC800 OA page renders business metadata in one text node rather
 * than separate fields. Parse only the observed
 * `!!!发起人-状态-优先级-【所属项目】-【标题】` convention; anything else remains
 * an unclassified summary.
 */
export function parseTodoText(summary: string): Omit<TodoItem, "id" | "occurredAt"> {
  const normalized = normalize(summary);
  const content = normalized.replace(/^[!！]+\s*/, "");
  const brackets = [...content.matchAll(/【(?<value>[^】]+)】/g)];
  const firstBracketIndex = brackets[0]?.index;
  if (firstBracketIndex === undefined) return { summary: normalized, parseConfidence: "partial" };

  const metadata = content.slice(0, firstBracketIndex).replace(/[-–—]\s*$/, "");
  const fields = metadata.split("-").map(normalize).filter(Boolean);
  if (fields.length < 3) return { summary: normalized, parseConfidence: "partial" };

  const initiator = fields[0];
  const priority = fields.at(-1);
  const status = fields.slice(1, -1).join("-");
  const title = brackets.at(-1)?.groups?.value;

  return {
    summary: normalized,
    initiator,
    status: status || undefined,
    priority,
    title: title ? normalize(title) : undefined,
    parseConfidence: status && title ? "structured" : "partial",
  };
}

async function rowToItem(row: Locator): Promise<TodoItem> {
  const content = normalize(await row.locator(".cont .content").innerText());
  const occurredAt = normalize(await row.locator(".cont .ext .date").innerText());
  const parsed = parseTodoText(content);
  return {
    id: (await row.getAttribute("uuid")) ?? undefined,
    ...parsed,
    occurredAt: occurredAt || undefined,
  };
}

export async function readVisibleTodos(page: Page): Promise<TodoReadResult> {
  const rows = page.locator(ROW_SELECTOR);
  const loadedCount = await rows.count();
  const items = await Promise.all(Array.from({ length: loadedCount }, (_, index) => rowToItem(rows.nth(index))));
  return { loadedCount, items };
}
