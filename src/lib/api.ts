const BILLS_KEY = 'fesco_bills_v2';
const HISTORY_KEY = 'fesco_bill_history_v2';
const SETTINGS_KEY = 'fesco_settings_v2';

const VALID_ACCOUNTS = new Set(['CASH', 'EASYPAISA', 'JAZZCASH', 'BANK']);

function normalizeAccount(acc) {
  const upper = String(acc || 'CASH').toUpperCase().trim();
  return VALID_ACCOUNTS.has(upper) ? upper : 'CASH';
}

const DEFAULT_SETTINGS = {
  id: 1,
  shop_name: 'Zahid Mobiles and Photo State',
  owner_name: 'Zahid Nawaz',
  currency_code: 'PKR',
  default_commission: 30,
  backup_location_label: 'Device Documents / Downloads Folder',
  auto_backup_reminder: 1,
  updated_at: new Date().toISOString(),
};

function getTodayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getPlusDaysStr(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getMonthStr(dateStr) {
  return dateStr && dateStr.length >= 7 ? dateStr.slice(0, 7) : getTodayStr().slice(0, 7);
}

function formatMonthText(monthKey) {
  const [y, m] = monthKey.split('-');
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${names[Number(m) - 1] || m} ${y}`;
}

function computeBalances(billAmount, receivedRaw, status) {
  const total = Math.max(0, Number(billAmount || 0));
  if (status === 'PAID') {
    return { received_amount: total, remaining_amount: 0 };
  }
  const received = Math.min(total, Math.max(0, Number(receivedRaw || 0)));
  const remaining = Math.max(0, total - received);
  return { received_amount: received, remaining_amount: remaining };
}

function readBills() {
  try {
    return JSON.parse(localStorage.getItem(BILLS_KEY) || '[]');
  } catch {
    return [];
  }
}

function writeBills(bills) {
  localStorage.setItem(BILLS_KEY, JSON.stringify(bills));
}

function readHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
  } catch {
    return [];
  }
}

function addHistory(entry) {
  const list = readHistory();
  list.unshift({
    ...entry,
    id: Date.now() + Math.floor(Math.random() * 1000),
    created_at: new Date().toISOString(),
  });
  localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
}

function readSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export const api = {
  async getDashboard() {
    const allBills = readBills();
    const today = getTodayStr();
    const soonLimit = getPlusDaysStr(2);
    const currentMonth = getMonthStr();

    // Filter bills strictly for the active current month so every month starts fresh at 0
    const bills = allBills.filter((b) => getMonthStr(b.bill_date || b.created_at) === currentMonth);

    const paid = bills.filter((b) => b.status === 'PAID');
    const unpaid = bills.filter((b) => b.status !== 'PAID');
    const todayBills = bills.filter((b) => (b.bill_date || b.created_at || '').startsWith(today));

    // Monthly serial number resets to #1 at the start of every new month
    const maxSerial = bills.reduce((max, b) => Math.max(max, Number(b.serial_number || 0)), 0);
    const recent = [...bills].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

    const urgentUnpaidBills = unpaid
      .filter((b) => b.due_date && b.due_date <= soonLimit)
      .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)));

    const udharBills = unpaid.filter((b) => {
      const { received_amount, remaining_amount } = computeBalances(
        b.bill_amount,
        b.received_amount,
        b.status
      );
      return received_amount > 0 && remaining_amount > 0;
    });

    const totalUdharAmount = udharBills.reduce((sum, b) => {
      const { remaining_amount } = computeBalances(b.bill_amount, b.received_amount, b.status);
      return sum + remaining_amount;
    }, 0);

    const accountTotals = {
      CASH: { count: 0, amount: 0 },
      EASYPAISA: { count: 0, amount: 0 },
      JAZZCASH: { count: 0, amount: 0 },
      BANK: { count: 0, amount: 0 },
    };

    for (const b of bills) {
      const acc = normalizeAccount(b.payment_account);
      accountTotals[acc].count += 1;
      accountTotals[acc].amount += Number(b.bill_amount || 0);
    }

    const currentMonthCommission = paid.reduce((s, b) => s + Number(b.commission || 0), 0);

    return {
      totalBills: bills.length,
      totalBillAmount: bills.reduce((s, b) => s + Number(b.bill_amount || 0), 0),
      totalCommissionEarned: currentMonthCommission,
      pendingCommission: unpaid.reduce((s, b) => s + Number(b.commission || 0), 0),
      paidBills: paid.length,
      unpaidBills: unpaid.length,
      todayBills: todayBills.length,
      todayCommission: todayBills.filter((b) => b.status === 'PAID').reduce((s, b) => s + Number(b.commission || 0), 0),
      currentMonthCommission,
      nextSerialNumber: maxSerial + 1,
      recentBills: recent.slice(0, 10),
      urgentUnpaidBills,
      totalUdharAmount,
      udharBillsCount: udharBills.length,
      accountTotals,
    };
  },

  async listBills(params = {}) {
    let bills = readBills();
    if (params.status === 'UDHAR') {
      bills = bills.filter((b) => {
        if (b.status === 'PAID') return false;
        const { received_amount, remaining_amount } = computeBalances(
          b.bill_amount,
          b.received_amount,
          b.status
        );
        return received_amount > 0 && remaining_amount > 0;
      });
    } else if (params.status && params.status !== 'ALL') {
      bills = bills.filter((b) => b.status === params.status);
    }
    if (params.account && params.account !== 'ALL') {
      bills = bills.filter((b) => normalizeAccount(b.payment_account) === params.account);
    }
    if (params.month) bills = bills.filter((b) => getMonthStr(b.bill_date || b.created_at) === params.month);
    if (params.date) bills = bills.filter((b) => (b.bill_date || b.created_at || '').startsWith(params.date));
    if (params.fromDate) bills = bills.filter((b) => (b.bill_date || b.created_at || '').slice(0, 10) >= params.fromDate);
    if (params.toDate) bills = bills.filter((b) => (b.bill_date || b.created_at || '').slice(0, 10) <= params.toDate);
    if (params.search) {
      const q = params.search.toLowerCase();
      bills = bills.filter(
        (b) =>
          String(b.reference_number || '').toLowerCase().includes(q) ||
          String(b.serial_number || '').toLowerCase().includes(q) ||
          String(b.customer_name || '').toLowerCase().includes(q) ||
          String(b.customer_phone || '').toLowerCase().includes(q) ||
          normalizeAccount(b.payment_account).toLowerCase().includes(q)
      );
    }
    bills.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0) || Number(b.serial_number || 0) - Number(a.serial_number || 0));
    return { bills };
  },

  async createBill(data) {
    const bills = readBills();
    const ref = String(data.reference_number || '').trim();
    const targetDate = data.bill_date || getTodayStr();
    const targetMonth = getMonthStr(targetDate);

    // Allow the same customer reference number in each new month, only block duplicates within the same month
    if (
      ref &&
      bills.some(
        (b) =>
          String(b.reference_number).trim() === ref &&
          getMonthStr(b.bill_date || b.created_at) === targetMonth
      )
    ) {
      throw new Error(`Reference number ${ref} is already entered for ${formatMonthText(targetMonth)}.`);
    }

    const monthBills = bills.filter((b) => getMonthStr(b.bill_date || b.created_at) === targetMonth);
    const maxMonthSerial = monthBills.reduce((max, b) => Math.max(max, Number(b.serial_number || 0)), 0);

    const now = new Date().toISOString();
    const billAmount = Number(data.bill_amount || 0);
    let status = data.status === 'PAID' ? 'PAID' : 'UNPAID';
    const rawReceived =
      data.received_amount !== undefined && data.received_amount !== ''
        ? Number(data.received_amount)
        : status === 'PAID'
          ? billAmount
          : 0;
    if (rawReceived >= billAmount && billAmount > 0) {
      status = 'PAID';
    }
    const { received_amount, remaining_amount } = computeBalances(billAmount, rawReceived, status);
    const commission = Number(data.commission ?? readSettings().default_commission);
    const payment_account = normalizeAccount(data.payment_account);

    const bill = {
      id: Date.now(),
      serial_number: Number(data.serial_number || maxMonthSerial + 1),
      reference_number: ref,
      customer_name: String(data.customer_name || '').trim(),
      customer_phone: String(data.customer_phone || '').trim(),
      payment_account,
      bill_amount: billAmount,
      received_amount,
      remaining_amount,
      commission,
      status,
      bill_date: targetDate,
      due_date: String(data.due_date || '').trim(),
      added_at: now,
      paid_at: status === 'PAID' ? now : null,
      notes: data.notes || '',
      created_at: now,
      updated_at: now,
    };
    bills.unshift(bill);
    writeBills(bills);
    addHistory({
      bill_id: bill.id,
      serial_number: bill.serial_number,
      reference_number: bill.reference_number,
      action: 'CREATED',
      old_status: null,
      new_status: status,
      commission_delta: status === 'PAID' ? commission : 0,
      note:
        remaining_amount > 0 && received_amount > 0
          ? `Bill added via ${payment_account} (Received ${received_amount}, Udhar ${remaining_amount})`
          : `Bill added via ${payment_account} (${status})`,
    });
    return { bill };
  },

  async updateBill(id, data) {
    const bills = readBills();
    const idx = bills.findIndex((b) => b.id === id);
    if (idx === -1) throw new Error('Bill not found.');
    const old = bills[idx];
    const billAmount =
      data.bill_amount !== undefined ? Number(data.bill_amount) : Number(old.bill_amount || 0);
    let status = data.status || old.status;
    const rawReceived =
      data.received_amount !== undefined
        ? Number(data.received_amount)
        : status === 'PAID'
          ? billAmount
          : Number(old.received_amount || 0);
    if (rawReceived >= billAmount && billAmount > 0 && data.status !== 'UNPAID') {
      status = 'PAID';
    }
    const { received_amount, remaining_amount } = computeBalances(billAmount, rawReceived, status);
    const comm = data.commission !== undefined ? Number(data.commission) : old.commission;
    const delta =
      (status === 'PAID' ? comm : 0) - (old.status === 'PAID' ? Number(old.commission || 0) : 0);
    const payment_account =
      data.payment_account !== undefined
        ? normalizeAccount(data.payment_account)
        : normalizeAccount(old.payment_account);

    const bill = {
      ...old,
      ...data,
      customer_name:
        data.customer_name !== undefined ? String(data.customer_name).trim() : old.customer_name || '',
      customer_phone:
        data.customer_phone !== undefined
          ? String(data.customer_phone).trim()
          : old.customer_phone || '',
      due_date:
        data.due_date !== undefined ? String(data.due_date).trim() : old.due_date || '',
      payment_account,
      bill_amount: billAmount,
      received_amount,
      remaining_amount,
      commission: comm,
      status,
      paid_at: status === 'PAID' ? old.paid_at || new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    };
    bills[idx] = bill;
    writeBills(bills);
    addHistory({
      bill_id: bill.id,
      serial_number: bill.serial_number,
      reference_number: bill.reference_number,
      action: 'UPDATED',
      old_status: old.status,
      new_status: status,
      commission_delta: delta,
      note:
        remaining_amount > 0 && received_amount > 0
          ? `Updated via ${payment_account} (Received ${received_amount}, Udhar ${remaining_amount})`
          : `Bill updated (${payment_account})`,
    });
    return { bill };
  },

  async setBillStatus(id, nextStatus) {
    const bills = readBills();
    const idx = bills.findIndex((b) => b.id === id);
    if (idx === -1) throw new Error('Bill not found.');
    const old = bills[idx];
    if (old.status === nextStatus) return { bill: old, changed: false };
    const billAmount = Number(old.bill_amount || 0);
    const { received_amount, remaining_amount } = computeBalances(
      billAmount,
      nextStatus === 'PAID' ? billAmount : 0,
      nextStatus
    );
    const delta = nextStatus === 'PAID' ? Number(old.commission || 0) : -Number(old.commission || 0);
    const bill = {
      ...old,
      status: nextStatus,
      received_amount,
      remaining_amount,
      paid_at: nextStatus === 'PAID' ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    };
    bills[idx] = bill;
    writeBills(bills);
    addHistory({
      bill_id: bill.id,
      serial_number: bill.serial_number,
      reference_number: bill.reference_number,
      action: nextStatus === 'PAID' ? 'MARKED_PAID' : 'MARKED_UNPAID',
      old_status: old.status,
      new_status: nextStatus,
      commission_delta: delta,
      note: nextStatus === 'PAID' ? 'Full payment collected' : 'Marked unpaid',
    });
    return { bill, changed: true };
  },

  async deleteBill(id) {
    const bills = readBills();
    const target = bills.find((b) => b.id === id);
    if (!target) return { deleted: false };
    writeBills(bills.filter((b) => b.id !== id));
    addHistory({
      bill_id: target.id,
      serial_number: target.serial_number,
      reference_number: target.reference_number,
      action: 'DELETED',
      old_status: target.status,
      new_status: null,
      commission_delta: target.status === 'PAID' ? -Number(target.commission || 0) : 0,
      note: 'Bill deleted',
    });
    return { deleted: true };
  },

  async getMonths() {
    const bills = readBills();
    const map = new Map();
    for (const b of bills) {
      const key = getMonthStr(b.bill_date || b.created_at);
      if (!map.has(key)) {
        map.set(key, { monthKey: key, label: formatMonthText(key), totalBills: 0, paidBills: 0, unpaidBills: 0, totalBillAmount: 0, earnedCommission: 0, pendingCommission: 0 });
      }
      const m = map.get(key);
      m.totalBills += 1;
      m.totalBillAmount += Number(b.bill_amount || 0);
      if (b.status === 'PAID') {
        m.paidBills += 1;
        m.earnedCommission += Number(b.commission || 0);
      } else {
        m.unpaidBills += 1;
        m.pendingCommission += Number(b.commission || 0);
      }
    }
    return { months: Array.from(map.values()).sort((a, b) => b.monthKey.localeCompare(a.monthKey)) };
  },

  async getHistory(limit = 200) {
    return { history: readHistory().slice(0, limit) };
  },

  async getBillHistory(billId) {
    return {
      bill: readBills().find((b) => b.id === billId),
      history: readHistory().filter((h) => h.bill_id === billId),
    };
  },

  async getSettings() {
    const bills = readBills();
    const history = readHistory();
    return {
      settings: readSettings(),
      dbInfo: {
        dbFile: 'Device Local Storage',
        totalBills: bills.length,
        totalHistoryEntries: history.length,
        dbSizeBytes: new Blob([JSON.stringify({ bills, history })]).size,
      },
    };
  },

  async updateSettings(patch) {
    const updated = { ...readSettings(), ...patch, updated_at: new Date().toISOString() };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(updated));
    return { settings: updated };
  },

  async exportBackup(scope = 'all', filter) {
    let bills = readBills();
    if (scope === 'daily' && filter) bills = bills.filter((b) => (b.bill_date || b.created_at || '').startsWith(filter));
    if (scope === 'monthly' && filter) bills = bills.filter((b) => getMonthStr(b.bill_date || b.created_at) === filter);
    return { version: 1, exportedAt: new Date().toISOString(), settings: readSettings(), bills, bill_history: readHistory() };
  },

  async restoreBackup(payload, mode = 'merge') {
    const incoming = Array.isArray(payload.bills) ? payload.bills : [];
    let finalBills = incoming;
    if (mode !== 'replace') {
      const existing = readBills();
      const monthRefs = new Set(
        existing.map((b) => `${getMonthStr(b.bill_date || b.created_at)}_${String(b.reference_number)}`)
      );
      finalBills = [
        ...existing,
        ...incoming.filter(
          (b) => !monthRefs.has(`${getMonthStr(b.bill_date || b.created_at)}_${String(b.reference_number)}`)
        ),
      ];
    }
    writeBills(finalBills);
    if (Array.isArray(payload.bill_history) && mode === 'replace') localStorage.setItem(HISTORY_KEY, JSON.stringify(payload.bill_history));
    if (payload.settings && mode === 'replace') localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...readSettings(), ...payload.settings }));
    return {
      restoredBills: incoming.length,
      totalCommissionEarned: finalBills.filter((b) => b.status === 'PAID').reduce((s, b) => s + Number(b.commission || 0), 0),
    };
  },
};
