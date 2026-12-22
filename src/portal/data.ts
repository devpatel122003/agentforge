/**
 * Fictional, seeded data for the three local portals.
 * Core records (the ones goals refer to) are identical in every layout.
 * Each layout seed adds different distractor records, row order and page size.
 * Layout 0 is the recording layout; layouts 1-4 are used for evaluation.
 */
export interface Invoice {
  rid: string;
  number: string;
  customer: string;
  status: "overdue" | "paid" | "draft";
  amount: number;
  due: string;
  lines: { desc: string; qty: number; unit: number }[];
}
export interface Item {
  rid: string;
  sku: string;
  name: string;
  warehouse: "Boston" | "Denver" | "Austin";
  onHand: number;
  reorder: number;
  movements: { date: string; delta: number; note: string }[];
}
export interface Ticket {
  rid: string;
  key: string;
  subject: string;
  requester: string;
  priority: "high" | "normal" | "low";
  status: "open" | "pending" | "resolved";
  assignee: string;
  invoice?: string;
  messages: string[];
}
export interface Dataset {
  layout: number;
  pageSize: number;
  invoices: Invoice[];
  items: Item[];
  tickets: Ticket[];
}

export const dataVersion = "portal-data/1";

export function rng(seed: number) {
  let a = seed >>> 0 || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffle<T>(xs: T[], r: () => number): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const coreInvoices = (): Invoice[] => [
  inv("INV-17", "Acorn", "overdue", 1240, "2026-10-01", [
    ["Bookkeeping, September", 1, 900],
    ["Payroll run", 2, 170],
  ]),
  inv("INV-18", "Acorn", "paid", 410, "2026-08-01", [["Payroll run", 2, 205]]),
  inv("INV-71", "Acorn Holdings", "overdue", 3020, "2026-09-15", [["Audit preparation", 1, 3020]]),
  inv("INV-24", "Birch & Co", "paid", 860, "2026-09-20", [["Tax filing", 1, 860]]),
  inv("INV-35", "Dune Foods", "paid", 2310, "2026-09-30", [
    ["Inventory count", 3, 520],
    ["Travel", 1, 750],
  ]),
  inv("INV-41", "Cedar Studio", "draft", 415, "2026-12-31", [["Design review", 1, 415]]),
  inv("INV-52", "Elm Street Bakery", "overdue", 975, "2026-10-12", [
    ["Bookkeeping, September", 1, 650],
    ["Receipt scanning", 5, 65],
  ]),
];
function inv(
  number: string,
  customer: string,
  status: Invoice["status"],
  amount: number,
  due: string,
  lines: [string, number, number][],
): Invoice {
  return {
    rid: "i" + number.slice(4),
    number,
    customer,
    status,
    amount,
    due,
    lines: lines.map(([desc, qty, unit]) => ({ desc, qty, unit })),
  };
}
const coreItems = (): Item[] => [
  item("SKU-1042", "Hex bolts M6", "Boston", 340, 200),
  item("SKU-1043", "Hex bolts M8", "Boston", 120, 100),
  item("SKU-2210", "Pallet wrap 500mm", "Boston", 12, 40),
  item("SKU-3307", "Safety gloves L", "Denver", 8, 25),
  item("SKU-4410", "Label printer ribbon", "Denver", 60, 20),
];
function item(sku: string, name: string, warehouse: Item["warehouse"], onHand: number, reorder: number): Item {
  return {
    rid: "s" + sku.slice(4),
    sku,
    name,
    warehouse,
    onHand,
    reorder,
    movements: [
      { date: "2026-11-02", delta: onHand + 20, note: "Received" },
      { date: "2026-11-20", delta: -20, note: "Picked for order" },
    ],
  };
}
const coreTickets = (): Ticket[] => [
  tkt("T-104", "Cannot download invoice PDF", "Maya Lin", "high", "open"),
  tkt("T-105", "Cannot download invoice CSV", "Maya Lin", "normal", "open"),
  tkt("T-118", "Wrong shipping address", "Omar Haddad", "normal", "open"),
  tkt("T-122", "Refund request", "Priya Raman", "normal", "pending"),
  tkt("T-090", "Login loop after reset", "Sam Ortiz", "low", "resolved"),
  {
    ...tkt("T-131", "Question about INV-17", "Lee Park", "normal", "open"),
    invoice: "INV-17",
  },
];
function tkt(
  key: string,
  subject: string,
  requester: string,
  priority: Ticket["priority"],
  status: Ticket["status"],
): Ticket {
  return {
    rid: "t" + key.slice(2),
    key,
    subject,
    requester,
    priority,
    status,
    assignee: "Unassigned",
    messages: [subject + ". Can you take a look?"],
  };
}

const fakeCustomers = [
  "Fjord Analytics",
  "Granite Works",
  "Harbor Lane",
  "Iris Dental",
  "Juniper Labs",
  "Kestrel Air",
  "Lumen Print",
  "Maple Clinic",
  "Nimbus Tea",
  "Orchard Row",
];
const fakeItems = [
  "Cable ties 200mm",
  "Packing tape",
  "Box cutter",
  "Shelf labels",
  "Hi-vis vest M",
  "Torque wrench",
  "Zip bags small",
  "Floor marking tape",
];
const fakePeople = [
  "Ana Silva",
  "Ben Okafor",
  "Chloe Martin",
  "Dmitri Petrov",
  "Ewa Nowak",
  "Farah Aziz",
  "Gus Lindqvist",
];
const fakeSubjects = [
  "Password reset email missing",
  "Export is slow",
  "Duplicate charge",
  "Change billing contact",
  "Add a new user",
  "Report shows wrong totals",
];

export function dataset(layout: number): Dataset {
  const r = rng(1000 + layout * 7919);
  const pageSize = [8, 6, 10, 7, 9][layout % 5];
  const statuses: Invoice["status"][] = ["overdue", "paid", "draft"];
  const invoices = coreInvoices();
  const n = 6 + Math.floor(r() * 8);
  for (let i = 0; i < n; i++) {
    const num = 100 + Math.floor(r() * 899);
    const number = "INV-" + num;
    if (invoices.some((x) => x.number === number)) continue;
    invoices.push(
      inv(
        number,
        fakeCustomers[Math.floor(r() * fakeCustomers.length)],
        statuses[Math.floor(r() * 3)],
        100 + Math.floor(r() * 4000),
        "2026-1" + Math.floor(r() * 3) + "-1" + Math.floor(r() * 9),
        [["Services", 1, 100 + Math.floor(r() * 900)]],
      ),
    );
  }
  const whs: Item["warehouse"][] = ["Boston", "Denver", "Austin"];
  const items = coreItems();
  const m = 5 + Math.floor(r() * 6);
  for (let i = 0; i < m; i++) {
    const sku = "SKU-" + (5000 + Math.floor(r() * 4999));
    if (items.some((x) => x.sku === sku)) continue;
    const reorder = 10 + Math.floor(r() * 50);
    items.push(
      item(
        sku,
        fakeItems[Math.floor(r() * fakeItems.length)],
        whs[Math.floor(r() * 3)],
        Math.floor(r() * 200),
        reorder,
      ),
    );
  }
  const prios: Ticket["priority"][] = ["high", "normal", "low"];
  const tstat: Ticket["status"][] = ["open", "pending", "resolved"];
  const tickets = coreTickets();
  const k = 6 + Math.floor(r() * 8);
  for (let i = 0; i < k; i++) {
    const key = "T-" + (200 + Math.floor(r() * 700));
    if (tickets.some((x) => x.key === key)) continue;
    tickets.push(
      tkt(
        key,
        fakeSubjects[Math.floor(r() * fakeSubjects.length)],
        fakePeople[Math.floor(r() * fakePeople.length)],
        prios[Math.floor(r() * 3)],
        tstat[Math.floor(r() * 3)],
      ),
    );
  }
  return {
    layout,
    pageSize,
    invoices: shuffle(invoices, r),
    items: shuffle(items, r),
    tickets: shuffle(tickets, r),
  };
}
