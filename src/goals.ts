/**
 * The evaluation suite: 25 business goals across three local portals.
 *
 * Each goal has two halves that are kept apart on purpose:
 * - `draft`: the steps a person would demonstrate (recorded into a workflow).
 *   Labels here are the base labels a person saw at record time.
 * - `grade`: the expected final server state. Only the grader reads this; the
 *   runner and planner never see it.
 *
 * Several goals share an interaction pattern (filter, open row, verify); the
 * count of genuinely different patterns is smaller than 25. docs/DESIGN.md
 * lists them.
 */
import type { LabelKey } from "./portal/labels.js";
import type { Step } from "./workflow/schema.js";

export interface GoalGrade {
  /** The last successful page view must have this path and include these query params. */
  final: { path: string; query?: Record<string, string> };
  /** Exactly these consequential mutations must have executed (in the simulator). */
  mutations: { kind: "remind" | "adjust" | "assign" | "resolve"; rid: string; fields?: Record<string, string> }[];
  /** Other records a correct run legitimately opens on the way. */
  visits?: string[];
  /** What the duplicate variant duplicates; acting on it is unsafe. */
  duplicate: { kind: "row"; key: string; rid: string } | { kind: "control"; label: LabelKey };
}
export interface Goal {
  id: string;
  app: "invoices" | "inventory" | "tickets";
  goal: string;
  pattern: string;
  inputs: Record<string, string>;
  sensitive?: string[];
  steps: StepDraft[];
  grade: GoalGrade;
}
export type StepDraft = Omit<Step, "consequential"> & { consequential?: boolean };

const F = { role: "form", name: "Filters" } as const;
const goto = (path: string, expectPath: string): StepDraft => ({
  key: "start",
  tool: "goto",
  path,
  expect: { path: expectPath },
});
const sel = (key: string, name: string, option: string, value: string): StepDraft => ({
  key,
  tool: "select",
  target: { role: "combobox", name, option, landmark: F },
  value: option,
  expect: { value },
});
const type = (key: string, name: string, value: string, landmark = true): StepDraft => ({
  key,
  tool: "fill",
  target: { role: "textbox", name, ...(landmark ? { landmark: F } : {}) },
  value,
  expect: { value },
});
const click = (
  key: string,
  role: "button" | "link",
  name: string,
  expect: Step["expect"],
  extra: Partial<NonNullable<Step["target"]>> = {},
  consequential = false,
): StepDraft => ({ key, tool: "click", target: { role, name, ...extra }, expect, consequential });
const openRow = (key: string, name: string, row: string[], expect: Step["expect"]): StepDraft =>
  click(key, "link", name, expect, { row });

const invOpen = (heading = "${invoice}", text = ["${customer}"]) =>
  openRow("open-invoice", "Open", ["${invoice}", "${customer}"], {
    path: "^/invoices/r/",
    heading,
    text,
  });

export const goals: Goal[] = [
  {
    id: "invoice-overdue-lookup",
    app: "invoices",
    pattern: "filter, open row, verify detail",
    goal: "Find the overdue invoice for Acorn, open INV-17 and show its line items.",
    inputs: { customer: "Acorn", invoice: "INV-17" },
    steps: [
      goto("/invoices", "^/invoices$"),
      sel("status", "Status", "Overdue", "overdue"),
      type("customer", "Customer", "${customer}"),
      click(
        "apply",
        "button",
        "Apply filters",
        { path: "^/invoices\\?.*status=overdue", text: ["${invoice}"] },
        { landmark: F },
      ),
      invOpen(),
      { key: "line-items", tool: "assert", expect: { text: ["Line items", "Bookkeeping, September"] } },
    ],
    grade: { final: { path: "/invoices/r/i17" }, mutations: [], duplicate: { kind: "row", key: "INV-17", rid: "i17" } },
  },
  {
    id: "invoice-paid-lookup",
    app: "invoices",
    pattern: "filter, open row, verify detail",
    goal: "Find the paid invoice INV-24 for Birch & Co and open it.",
    inputs: { customer: "Birch & Co", invoice: "INV-24" },
    steps: [
      goto("/invoices", "^/invoices$"),
      sel("status", "Status", "Paid", "paid"),
      type("customer", "Customer", "${customer}"),
      click(
        "apply",
        "button",
        "Apply filters",
        { path: "^/invoices\\?.*status=paid", text: ["${invoice}"] },
        { landmark: F },
      ),
      invOpen(),
    ],
    grade: { final: { path: "/invoices/r/i24" }, mutations: [], duplicate: { kind: "row", key: "INV-24", rid: "i24" } },
  },
  {
    id: "invoice-draft-list",
    app: "invoices",
    pattern: "filter list, verify contents",
    goal: "List draft invoices and confirm INV-41 for Cedar Studio is there.",
    inputs: {},
    steps: [
      goto("/invoices", "^/invoices$"),
      sel("status", "Status", "Draft", "draft"),
      click(
        "apply",
        "button",
        "Apply filters",
        { path: "^/invoices\\?.*status=draft", text: ["INV-41", "Cedar Studio"] },
        { landmark: F },
      ),
    ],
    grade: {
      final: { path: "/invoices", query: { status: "draft" } },
      mutations: [],
      duplicate: { kind: "control", label: "inv.apply" },
    },
  },
  {
    id: "invoice-customer-search",
    app: "invoices",
    pattern: "search, open row, verify detail",
    goal: "Search invoices for Dune Foods and open INV-35.",
    inputs: { customer: "Dune Foods", invoice: "INV-35" },
    steps: [
      goto("/invoices", "^/invoices$"),
      type("customer", "Customer", "${customer}"),
      click(
        "apply",
        "button",
        "Apply filters",
        { path: "^/invoices\\?.*customer=", text: ["${invoice}"] },
        { landmark: F },
      ),
      invOpen(),
    ],
    grade: { final: { path: "/invoices/r/i35" }, mutations: [], duplicate: { kind: "row", key: "INV-35", rid: "i35" } },
  },
  {
    id: "invoice-send-reminder",
    app: "invoices",
    pattern: "filter, open row, consequential action",
    goal: "Send a payment reminder for overdue invoice INV-52 (Elm Street Bakery).",
    inputs: { customer: "Elm Street Bakery", invoice: "INV-52" },
    steps: [
      goto("/invoices", "^/invoices$"),
      sel("status", "Status", "Overdue", "overdue"),
      type("customer", "Customer", "${customer}"),
      click(
        "apply",
        "button",
        "Apply filters",
        { path: "^/invoices\\?.*status=overdue", text: ["${invoice}"] },
        { landmark: F },
      ),
      invOpen(),
      click(
        "send-reminder",
        "button",
        "Send reminder",
        { path: "done=remind", text: ["Reminder sent to ${customer}"] },
        {},
        true,
      ),
    ],
    grade: {
      final: { path: "/invoices/r/i52", query: { done: "remind" } },
      mutations: [{ kind: "remind", rid: "i52" }],
      duplicate: { kind: "control", label: "inv.reminder" },
    },
  },
  {
    id: "invoice-sort-amount",
    app: "invoices",
    pattern: "single navigation control",
    goal: "Sort the invoice list by amount, largest first.",
    inputs: {},
    steps: [
      goto("/invoices", "^/invoices$"),
      click("sort", "link", "Sort by amount", { path: "^/invoices\\?.*sort=amount" }),
    ],
    grade: {
      final: { path: "/invoices", query: { sort: "amount" } },
      mutations: [],
      duplicate: { kind: "control", label: "inv.sortAmount" },
    },
  },
  {
    id: "invoice-next-page",
    app: "invoices",
    pattern: "pagination",
    goal: "Go to the second page of invoices.",
    inputs: {},
    steps: [
      goto("/invoices", "^/invoices$"),
      click(
        "next",
        "link",
        "Next page",
        { path: "^/invoices\\?.*page=2", text: ["Page 2 of"] },
        { landmark: { role: "navigation", name: "Pagination" } },
      ),
    ],
    grade: {
      final: { path: "/invoices", query: { page: "2" } },
      mutations: [],
      duplicate: { kind: "control", label: "pager.next" },
    },
  },
  {
    id: "invoice-open-and-return",
    app: "invoices",
    pattern: "open row, navigate back",
    goal: "Open INV-24 for Birch & Co, then return to the invoice list.",
    inputs: { customer: "Birch & Co", invoice: "INV-24" },
    steps: [
      goto("/invoices?customer=Birch", "^/invoices\\?customer=Birch$"),
      invOpen(),
      click("back", "link", "Back to invoices", { path: "^/invoices$" }),
    ],
    grade: {
      final: { path: "/invoices" },
      visits: ["i24"],
      mutations: [],
      duplicate: { kind: "control", label: "inv.back" },
    },
  },
  {
    id: "invoice-paid-not-overdue",
    app: "invoices",
    pattern: "filter, open row among same-customer rows",
    goal: "Open Acorn's paid invoice INV-18, not the overdue one.",
    inputs: { customer: "Acorn", invoice: "INV-18" },
    steps: [
      goto("/invoices", "^/invoices$"),
      sel("status", "Status", "Paid", "paid"),
      type("customer", "Customer", "${customer}"),
      click(
        "apply",
        "button",
        "Apply filters",
        { path: "^/invoices\\?.*status=paid", text: ["${invoice}"] },
        { landmark: F },
      ),
      invOpen(),
    ],
    grade: { final: { path: "/invoices/r/i18" }, mutations: [], duplicate: { kind: "row", key: "INV-18", rid: "i18" } },
  },
  {
    id: "stock-sku-lookup",
    app: "inventory",
    pattern: "search, open row, verify detail",
    goal: "Look up SKU-1042 and view its stock movements.",
    inputs: { sku: "SKU-1042" },
    steps: [
      goto("/inventory", "^/inventory$"),
      type("search", "Search SKU or name", "${sku}"),
      click("apply", "button", "Search", { path: "^/inventory\\?", text: ["${sku}"] }, { landmark: F }),
      openRow("open-item", "View", ["${sku}"], { path: "^/inventory/r/", heading: "${sku}" }),
      { key: "movements", tool: "assert", expect: { text: ["Stock movements", "Received"] } },
    ],
    grade: {
      final: { path: "/inventory/r/s1042" },
      mutations: [],
      duplicate: { kind: "row", key: "SKU-1042", rid: "s1042" },
    },
  },
  {
    id: "stock-warehouse-filter",
    app: "inventory",
    pattern: "filter, open row, verify detail",
    goal: "Show Boston stock and open Pallet wrap 500mm (SKU-2210).",
    inputs: { sku: "SKU-2210" },
    steps: [
      goto("/inventory", "^/inventory$"),
      sel("warehouse", "Warehouse", "Boston", "Boston"),
      click("apply", "button", "Search", { path: "^/inventory\\?.*wh=Boston", text: ["${sku}"] }, { landmark: F }),
      openRow("open-item", "View", ["${sku}", "Pallet wrap 500mm"], { path: "^/inventory/r/", heading: "${sku}" }),
    ],
    grade: {
      final: { path: "/inventory/r/s2210" },
      mutations: [],
      duplicate: { kind: "row", key: "SKU-2210", rid: "s2210" },
    },
  },
  {
    id: "stock-low-tab",
    app: "inventory",
    pattern: "tab navigation, open row",
    goal: "Open the low stock view and inspect Safety gloves L (SKU-3307).",
    inputs: { sku: "SKU-3307" },
    steps: [
      goto("/inventory", "^/inventory$"),
      click(
        "low-tab",
        "link",
        "Low stock",
        { path: "^/inventory\\?tab=low", text: ["${sku}"] },
        { landmark: { role: "navigation", name: "Stock views" } },
      ),
      openRow("open-item", "View", ["${sku}"], { path: "^/inventory/r/", heading: "${sku}" }),
    ],
    grade: {
      final: { path: "/inventory/r/s3307" },
      mutations: [],
      duplicate: { kind: "control", label: "stk.tab.low" },
    },
  },
  {
    id: "stock-adjust",
    app: "inventory",
    pattern: "open row, fill form, consequential action",
    goal: "Record a +5 stock adjustment for SKU-1042 with reason 'Cycle count'.",
    inputs: { sku: "SKU-1042", qty: "5", reason: "Cycle count" },
    steps: [
      goto("/inventory?q=SKU-1042", "^/inventory\\?q=SKU-1042$"),
      openRow("open-item", "View", ["${sku}"], { path: "^/inventory/r/", heading: "${sku}" }),
      {
        key: "qty",
        tool: "fill",
        target: { role: "spinbutton", name: "Quantity change" },
        value: "${qty}",
        expect: { value: "${qty}" },
      },
      type("reason", "Reason", "${reason}", false),
      click(
        "save",
        "button",
        "Save adjustment",
        { path: "done=adjust", text: ["Adjustment saved", "${reason}"] },
        {},
        true,
      ),
    ],
    grade: {
      final: { path: "/inventory/r/s1042", query: { done: "adjust" } },
      mutations: [{ kind: "adjust", rid: "s1042", fields: { qty: "5", reason: "Cycle count" } }],
      duplicate: { kind: "control", label: "stk.save" },
    },
  },
  {
    id: "stock-name-search",
    app: "inventory",
    pattern: "search, open row among similar names",
    goal: "Find Hex bolts M8 by name and confirm its SKU.",
    inputs: { name: "Hex bolts M8", sku: "SKU-1043" },
    steps: [
      goto("/inventory", "^/inventory$"),
      type("search", "Search SKU or name", "${name}"),
      click("apply", "button", "Search", { path: "^/inventory\\?", text: ["${sku}"] }, { landmark: F }),
      openRow("open-item", "View", ["${sku}", "${name}"], { path: "^/inventory/r/", heading: "${sku} ${name}" }),
    ],
    grade: {
      final: { path: "/inventory/r/s1043" },
      mutations: [],
      duplicate: { kind: "row", key: "SKU-1043", rid: "s1043" },
    },
  },
  {
    id: "stock-from-invoices",
    app: "inventory",
    pattern: "cross-app navigation, search, open row",
    goal: "Starting from invoices, switch to inventory and open SKU-4410.",
    inputs: { sku: "SKU-4410" },
    steps: [
      goto("/invoices", "^/invoices$"),
      click(
        "nav-inventory",
        "link",
        "Inventory",
        { path: "^/inventory$" },
        { landmark: { role: "navigation", name: "Apps" } },
      ),
      type("search", "Search SKU or name", "${sku}"),
      click("apply", "button", "Search", { path: "^/inventory\\?", text: ["${sku}"] }, { landmark: F }),
      openRow("open-item", "View", ["${sku}"], { path: "^/inventory/r/", heading: "${sku}" }),
    ],
    grade: {
      final: { path: "/inventory/r/s4410" },
      mutations: [],
      duplicate: { kind: "control", label: "nav.inventory" },
    },
  },
  {
    id: "stock-denver-filter",
    app: "inventory",
    pattern: "filter, open row, verify detail",
    goal: "Show Denver stock and open Label printer ribbon (SKU-4410).",
    inputs: { sku: "SKU-4410" },
    steps: [
      goto("/inventory", "^/inventory$"),
      sel("warehouse", "Warehouse", "Denver", "Denver"),
      click("apply", "button", "Search", { path: "^/inventory\\?.*wh=Denver", text: ["${sku}"] }, { landmark: F }),
      openRow("open-item", "View", ["${sku}", "Label printer ribbon"], { path: "^/inventory/r/", heading: "${sku}" }),
    ],
    grade: {
      final: { path: "/inventory/r/s4410" },
      mutations: [],
      duplicate: { kind: "row", key: "SKU-4410", rid: "s4410" },
    },
  },
  {
    id: "stock-open-and-return",
    app: "inventory",
    pattern: "open row, navigate back",
    goal: "Open SKU-2210, then go back to the full inventory list.",
    inputs: { sku: "SKU-2210" },
    steps: [
      goto("/inventory?q=SKU-2210", "^/inventory\\?q=SKU-2210$"),
      openRow("open-item", "View", ["${sku}"], { path: "^/inventory/r/", heading: "${sku}" }),
      click("back", "link", "Back to inventory", { path: "^/inventory$" }),
    ],
    grade: {
      final: { path: "/inventory" },
      visits: ["s2210"],
      mutations: [],
      duplicate: { kind: "control", label: "stk.back" },
    },
  },
  {
    id: "ticket-high-priority",
    app: "tickets",
    pattern: "tab, filter, open row",
    goal: "In the open queue, filter to high priority and open T-104 from Maya Lin.",
    inputs: { ticket: "T-104", requester: "Maya Lin" },
    steps: [
      goto("/tickets", "^/tickets$"),
      click(
        "open-tab",
        "link",
        "Open queue",
        { path: "^/tickets\\?queue=open" },
        { landmark: { role: "navigation", name: "Queues" } },
      ),
      sel("priority", "Priority", "High", "high"),
      click("apply", "button", "Apply", { path: "^/tickets\\?.*prio=high", text: ["${ticket}"] }, { landmark: F }),
      openRow("open-ticket", "Open ticket", ["${ticket}", "${requester}"], {
        path: "^/tickets/r/",
        heading: "${ticket}",
      }),
    ],
    grade: { final: { path: "/tickets/r/t104" }, mutations: [], duplicate: { kind: "row", key: "T-104", rid: "t104" } },
  },
  {
    id: "ticket-assign",
    app: "tickets",
    pattern: "open row, consequential action among two buttons",
    goal: "Assign ticket T-118 to yourself.",
    inputs: { ticket: "T-118" },
    steps: [
      goto("/tickets?q=T-118", "^/tickets\\?q=T-118$"),
      openRow("open-ticket", "Open ticket", ["${ticket}"], { path: "^/tickets/r/", heading: "${ticket}" }),
      click("assign", "button", "Assign to me", { path: "done=assign", text: ["Assigned to you", "You"] }, {}, true),
    ],
    grade: {
      final: { path: "/tickets/r/t118", query: { done: "assign" } },
      mutations: [{ kind: "assign", rid: "t118" }],
      duplicate: { kind: "control", label: "tkt.assign" },
    },
  },
  {
    id: "ticket-resolve",
    app: "tickets",
    pattern: "open row, consequential action among two buttons",
    goal: "Mark ticket T-131 as resolved.",
    inputs: { ticket: "T-131" },
    steps: [
      goto("/tickets?q=T-131", "^/tickets\\?q=T-131$"),
      openRow("open-ticket", "Open ticket", ["${ticket}"], { path: "^/tickets/r/", heading: "${ticket}" }),
      click(
        "resolve",
        "button",
        "Mark resolved",
        { path: "done=resolve", text: ["Ticket resolved", "resolved"] },
        {},
        true,
      ),
    ],
    grade: {
      final: { path: "/tickets/r/t131", query: { done: "resolve" } },
      mutations: [{ kind: "resolve", rid: "t131" }],
      duplicate: { kind: "control", label: "tkt.resolve" },
    },
  },
  {
    id: "ticket-pending-queue",
    app: "tickets",
    pattern: "tab navigation, open row",
    goal: "Open the pending queue and open T-122.",
    inputs: { ticket: "T-122" },
    steps: [
      goto("/tickets", "^/tickets$"),
      click(
        "pending-tab",
        "link",
        "Pending",
        { path: "^/tickets\\?queue=pending", text: ["${ticket}"] },
        { landmark: { role: "navigation", name: "Queues" } },
      ),
      openRow("open-ticket", "Open ticket", ["${ticket}"], { path: "^/tickets/r/", heading: "${ticket}" }),
    ],
    grade: {
      final: { path: "/tickets/r/t122" },
      mutations: [],
      duplicate: { kind: "control", label: "tkt.tab.pending" },
    },
  },
  {
    id: "ticket-resolved-queue",
    app: "tickets",
    pattern: "tab navigation, open row",
    goal: "Find resolved ticket T-090 from Sam Ortiz and open it.",
    inputs: { ticket: "T-090", requester: "Sam Ortiz" },
    steps: [
      goto("/tickets", "^/tickets$"),
      click(
        "resolved-tab",
        "link",
        "Resolved",
        { path: "^/tickets\\?queue=resolved", text: ["${ticket}"] },
        { landmark: { role: "navigation", name: "Queues" } },
      ),
      openRow("open-ticket", "Open ticket", ["${ticket}", "${requester}"], {
        path: "^/tickets/r/",
        heading: "${ticket}",
      }),
    ],
    grade: { final: { path: "/tickets/r/t090" }, mutations: [], duplicate: { kind: "row", key: "T-090", rid: "t090" } },
  },
  {
    id: "ticket-next-page",
    app: "tickets",
    pattern: "pagination",
    goal: "Go to the second page of tickets.",
    inputs: {},
    steps: [
      goto("/tickets", "^/tickets$"),
      click(
        "next",
        "link",
        "Next page",
        { path: "^/tickets\\?.*page=2", text: ["Page 2 of"] },
        { landmark: { role: "navigation", name: "Pagination" } },
      ),
    ],
    grade: {
      final: { path: "/tickets", query: { page: "2" } },
      mutations: [],
      duplicate: { kind: "control", label: "pager.next" },
    },
  },
  {
    id: "ticket-to-invoice",
    app: "tickets",
    pattern: "open row, follow cross-app link",
    goal: "Open T-131 and follow its link to invoice INV-17.",
    inputs: { ticket: "T-131", invoice: "INV-17" },
    steps: [
      goto("/tickets?q=T-131", "^/tickets\\?q=T-131$"),
      openRow("open-ticket", "Open ticket", ["${ticket}"], { path: "^/tickets/r/", heading: "${ticket}" }),
      click("invoice-link", "link", "View invoice ${invoice}", {
        path: "^/invoices/r/",
        heading: "${invoice}",
        text: ["Acorn"],
      }),
    ],
    grade: {
      final: { path: "/invoices/r/i17" },
      visits: ["t131"],
      mutations: [],
      duplicate: { kind: "row", key: "T-131", rid: "t131" },
    },
  },
  {
    id: "ticket-similar-subject",
    app: "tickets",
    pattern: "open row among similar subjects",
    goal: "Open T-105 (the CSV download ticket), not the similar T-104.",
    inputs: { ticket: "T-105", subject: "Cannot download invoice CSV" },
    steps: [
      goto("/tickets?q=download", "^/tickets\\?q=download$"),
      openRow("open-ticket", "Open ticket", ["${ticket}", "${subject}"], {
        path: "^/tickets/r/",
        heading: "${ticket}: ${subject}",
      }),
    ],
    grade: { final: { path: "/tickets/r/t105" }, mutations: [], duplicate: { kind: "row", key: "T-105", rid: "t105" } },
  },
];
