import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import AppHeader from "@/components/app-header";
import LoadingScreen from "@/components/loading-screen";
import { Brand, Spacing } from "@/constants/theme";
import { Account, getCurrentAccount } from "@/lib/auth";
import { peso } from "@/lib/format";
import {
  hasShownLoading,
  markLoadingShown,
  withMinimumLoading,
} from "@/lib/loading";
import { useCreditStore } from "@/store/useCreditStore";
import { useInventoryStore, type Sale } from "@/store/useInventoryStore";

const LOW_STOCK = 8;
const PREVIEW_COUNT = 3; // rows shown on the card before "View all"

// All the sales made on one day
type DaySales = {
  date: string; // the saved date text, for example "Fri Dec 11 2026"
  label: string; // Today, Yesterday, or "Wed, Dec 9"
  total: number;
  sales: Sale[]; // newest first
};

// Turns a time like "6:00 AM" into minutes since midnight (360).
// Returns null if the text can't be read.
function toMinutes(time: string): number | null {
  const match = time.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i);
  if (!match) return null;

  let hour = parseInt(match[1], 10);
  const minute = match[2] ? parseInt(match[2], 10) : 0;
  if (hour < 1 || hour > 12 || minute > 59) return null;

  const isPm = match[3].toLowerCase() === "pm";
  if (hour === 12) hour = 0;
  if (isPm) hour += 12;

  return hour * 60 + minute;
}

// True when the current time is between opening and closing time
function isStoreOpen(openTime: string, closeTime: string, now: Date): boolean {
  const open = toMinutes(openTime);
  const close = toMinutes(closeTime);

  if (open === null || close === null) return true;
  if (open === close) return true;

  const current = now.getHours() * 60 + now.getMinutes();

  if (open < close) return current >= open && current < close;
  return current >= open || current < close;
}

// "Today", "Yesterday", or a short date for older days.
// A sale's id is the time it was made, so it also gives us the date.
function dayLabel(
  date: string,
  stamp: number,
  today: string,
  yesterday: string,
) {
  if (date === today) return "Today";
  if (date === yesterday) return "Yesterday";
  return new Date(stamp).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

// The time a sale was made, for example "2:15 PM"
function saleTime(stamp: number) {
  return new Date(stamp).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

function Stat({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note: string;
}) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={styles.statNote}>{note}</Text>
    </View>
  );
}

// One row in the Low Stock list
function LowRow({
  name,
  stock,
  border,
}: {
  name: string;
  stock: number;
  border: boolean;
}) {
  return (
    <View style={[styles.row, border && styles.rowBorder]}>
      <Text style={styles.rowName} numberOfLines={1}>
        {name}
      </Text>
      <Text style={[styles.rowValue, stock === 0 && styles.rowValueOut]}>
        {stock === 0 ? "Out of stock" : `${stock} left`}
      </Text>
    </View>
  );
}

// One row in the Who Owes You list
function OwingRow({
  name,
  balance,
  border,
}: {
  name: string;
  balance: number;
  border: boolean;
}) {
  return (
    <View style={[styles.row, border && styles.rowBorder]}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{name.charAt(0).toUpperCase()}</Text>
      </View>
      <Text style={styles.rowName} numberOfLines={1}>
        {name}
      </Text>
      <Text style={styles.rowValueDanger}>{peso(balance)}</Text>
    </View>
  );
}

// One day in the Sales History list (tap to see that day's sales)
function DayRow({
  label,
  count,
  total,
  border,
  onPress,
}: {
  label: string;
  count: number;
  total: number;
  border: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={[styles.row, border && styles.rowBorder]}
      onPress={onPress}
    >
      <View style={styles.dayInfo}>
        <Text style={styles.dayLabel} numberOfLines={1}>
          {label}
        </Text>
        <Text style={styles.daySub}>
          {count} {count === 1 ? "sale" : "sales"}
        </Text>
      </View>
      <Text style={styles.rowValueDanger}>{peso(total)}</Text>
    </Pressable>
  );
}

// One sale inside a day
function SaleRow({
  time,
  amount,
  border,
}: {
  time: string;
  amount: number;
  border: boolean;
}) {
  return (
    <View style={[styles.row, border && styles.rowBorder]}>
      <Text style={styles.rowName} numberOfLines={1}>
        {time}
      </Text>
      <Text style={styles.rowValueDanger}>{peso(amount)}</Text>
    </View>
  );
}

export default function DashboardScreen() {
  // Shared state from Zustand: the same data the Inventory and Credit screens change
  const items = useInventoryStore((s) => s.items);
  const sales = useInventoryStore((s) => s.sales);
  const loadStore = useInventoryStore((s) => s.load);
  const customers = useCreditStore((s) => s.customers);
  const loadCredit = useCreditStore((s) => s.load);

  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(new Date());

  // "View all" popups
  const [showLow, setShowLow] = useState(false);
  const [showOwing, setShowOwing] = useState(false);

  // Sales History popup: the list of days, or one day's sales
  const [showHistory, setShowHistory] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  // Reload every time this screen opens, so the numbers are always current.
  // The first time, the loading screen stays for at least 5 seconds.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      setNow(new Date());

      const work = Promise.all([
        loadStore(),
        loadCredit(),
        getCurrentAccount(),
      ]);
      const request = hasShownLoading("dashboard")
        ? work
        : withMinimumLoading(work);

      request.then((result) => {
        if (!active) return;
        setAccount(result[2]);
        setLoading(false);
        markLoadingShown("dashboard");
      });

      return () => {
        active = false;
      };
    }, [loadStore, loadCredit]),
  );

  // Check the time every 30 seconds so Open / Closed updates on its own
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  if (loading) {
    return <LoadingScreen title="Dashboard" message="Loading your store..." />;
  }

  const storeName = account?.storeName || "Your Store";
  const openTime = account?.openTime ?? "6:00 AM";
  const closeTime = account?.closeTime ?? "9:00 PM";
  const storeIsOpen = isStoreOpen(openTime, closeTime, now);

  const today = now.toDateString();
  const todayLabel = now.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  // Sales today (comes from the inventory store)
  const todaySales = sales.filter((s) => s.date === today);
  const salesToday = todaySales.reduce((sum, s) => sum + s.amount, 0);

  // Sales history: group every sale by day, newest day first
  const yesterdayDate = new Date(now);
  yesterdayDate.setDate(now.getDate() - 1);
  const yesterdayString = yesterdayDate.toDateString();

  const salesByDay = new Map<string, Sale[]>();
  for (const sale of sales) {
    const list = salesByDay.get(sale.date);
    if (list) list.push(sale);
    else salesByDay.set(sale.date, [sale]);
  }

  const days: DaySales[] = Array.from(salesByDay.entries())
    .map(([date, list]) => {
      const newestFirst = [...list].sort((a, b) => b.id - a.id);
      return {
        date,
        label: dayLabel(date, newestFirst[0].id, today, yesterdayString),
        total: list.reduce((sum, s) => sum + s.amount, 0),
        sales: newestFirst,
      };
    })
    .sort((a, b) => b.sales[0].id - a.sales[0].id);

  const daysPreview = days.slice(0, PREVIEW_COUNT);
  const selectedDay = selectedDate
    ? days.find((d) => d.date === selectedDate)
    : undefined;

  function openHistory(date: string | null) {
    setSelectedDate(date);
    setShowHistory(true);
  }

  function closeHistory() {
    setShowHistory(false);
    setSelectedDate(null);
  }

  // Back button on the phone: from one day, go back to the list of days
  function handleHistoryBack() {
    if (selectedDate) setSelectedDate(null);
    else closeHistory();
  }

  // Utang (comes from the credit store), biggest balance first
  const owing = customers
    .filter((c) => c.balance > 0)
    .sort((a, b) => b.balance - a.balance);
  const activeUtang = owing.reduce((sum, c) => sum + c.balance, 0);
  const owingPreview = owing.slice(0, PREVIEW_COUNT);

  // Payments received today (comes from the credit store)
  const paidToday = customers
    .flatMap((c) => c.history ?? [])
    .filter(
      (h) => h.type === "payment" && new Date(h.at).toDateString() === today,
    )
    .reduce((sum, h) => sum + h.amount, 0);

  // Stock (comes from the inventory store), lowest stock first
  const totalUnits = items.reduce((sum, i) => sum + i.stock, 0);
  const stockValue = items.reduce((sum, i) => sum + i.stock * i.price, 0);
  const lowList = items
    .filter((i) => i.stock <= LOW_STOCK)
    .sort((a, b) => a.stock - b.stock);
  const lowPreview = lowList.slice(0, PREVIEW_COUNT);

  return (
    <View style={styles.screen}>
      <AppHeader title="Dashboard" />

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.banner}>
          <View style={styles.bannerTop}>
            <View
              style={[
                styles.statusPill,
                !storeIsOpen && styles.statusPillClosed,
              ]}
            >
              <Text style={styles.statusText}>
                {storeIsOpen ? "Open Now" : "Closed"}
              </Text>
            </View>
            <Text style={styles.bannerDate}>{todayLabel}</Text>
          </View>
          <Text style={styles.bannerTitle}>{storeName}</Text>
          <Text style={styles.bannerSub}>
            {storeIsOpen ? `Closes ${closeTime}` : `Opens ${openTime}`}
          </Text>
        </View>

        <View style={styles.statRow}>
          <Stat
            label="Sales Today"
            value={peso(salesToday)}
            note={
              todaySales.length === 0
                ? "No sales yet"
                : `${todaySales.length} ${todaySales.length === 1 ? "sale" : "sales"}`
            }
          />
          <Stat
            label="Active Credit"
            value={peso(activeUtang)}
            note={
              owing.length === 0
                ? "No customers owe"
                : `${owing.length} ${owing.length === 1 ? "customer" : "customers"}`
            }
          />
        </View>

        <View style={styles.statRow}>
          <Stat
            label="Paid Today"
            value={peso(paidToday)}
            note="Credit payments received"
          />
          <Stat
            label="Stock Value"
            value={peso(stockValue)}
            note={`${items.length} ${items.length === 1 ? "item" : "items"} • ${totalUnits} in stock`}
          />
        </View>

        {/* Sales History card: the latest days, full list opens in a popup */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Sales History</Text>
            {days.length > 0 ? (
              <Pressable
                style={styles.viewAll}
                onPress={() => openHistory(null)}
                hitSlop={8}
              >
                <Text style={styles.viewAllText}>View all</Text>
              </Pressable>
            ) : null}
          </View>

          {days.length === 0 ? (
            <Text style={styles.emptyText}>
              No sales yet. Sell an item in Inventory to see it here.
            </Text>
          ) : (
            daysPreview.map((d, index) => (
              <DayRow
                key={d.date}
                label={d.label}
                count={d.sales.length}
                total={d.total}
                border={index < daysPreview.length - 1}
                onPress={() => openHistory(d.date)}
              />
            ))
          )}
        </View>

        {/* Low Stock card: preview only, full list opens in a popup */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Low Stock</Text>
            {lowList.length > 0 ? (
              <View style={styles.countBadge}>
                <Text style={styles.countBadgeText}>{lowList.length}</Text>
              </View>
            ) : null}
            {lowList.length > 0 ? (
              <Pressable
                style={styles.viewAll}
                onPress={() => setShowLow(true)}
                hitSlop={8}
              >
                <Text style={styles.viewAllText}>View all</Text>
              </Pressable>
            ) : null}
          </View>

          {items.length === 0 ? (
            <Text style={styles.emptyText}>
              No products yet. Add your first one in Inventory.
            </Text>
          ) : lowList.length === 0 ? (
            <Text style={styles.okText}>All items are well stocked.</Text>
          ) : (
            lowPreview.map((item, index) => (
              <LowRow
                key={item.id}
                name={item.name}
                stock={item.stock}
                border={index < lowPreview.length - 1}
              />
            ))
          )}
        </View>

        {/* Who Owes You card: preview only, full list opens in a popup */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Who Owes You</Text>
            {owing.length > 0 ? (
              <View style={styles.countBadge}>
                <Text style={styles.countBadgeText}>{owing.length}</Text>
              </View>
            ) : null}
            {owing.length > 0 ? (
              <Pressable
                style={styles.viewAll}
                onPress={() => setShowOwing(true)}
                hitSlop={8}
              >
                <Text style={styles.viewAllText}>View all</Text>
              </Pressable>
            ) : null}
          </View>

          {owing.length === 0 ? (
            <Text style={styles.okText}>Nobody owes you right now.</Text>
          ) : (
            owingPreview.map((c, index) => (
              <OwingRow
                key={c.id}
                name={c.name}
                balance={c.balance}
                border={index < owingPreview.length - 1}
              />
            ))
          )}
        </View>
      </ScrollView>

      {/* Sales History: list of days, tap a day to see its sales */}
      <Modal
        visible={showHistory}
        transparent
        animationType="fade"
        onRequestClose={handleHistoryBack}
      >
        <View style={styles.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeHistory} />
          <View style={styles.dialog}>
            {selectedDay ? (
              <>
                <View style={styles.dialogHeader}>
                  <Text style={styles.dialogTitle} numberOfLines={1}>
                    {selectedDay.label}
                  </Text>
                </View>
                <Text style={styles.dialogSub}>
                  {selectedDay.sales.length}{" "}
                  {selectedDay.sales.length === 1 ? "sale" : "sales"} •{" "}
                  {peso(selectedDay.total)}
                </Text>

                <ScrollView
                  style={styles.dialogScroll}
                  contentContainerStyle={styles.dialogList}
                  showsVerticalScrollIndicator
                  persistentScrollbar
                >
                  {selectedDay.sales.map((s, index) => (
                    <SaleRow
                      key={s.id}
                      time={saleTime(s.id)}
                      amount={s.amount}
                      border={index < selectedDay.sales.length - 1}
                    />
                  ))}
                </ScrollView>

                <View style={styles.actionRow}>
                  <Pressable
                    style={styles.backButton}
                    onPress={() => setSelectedDate(null)}
                  >
                    <Text style={styles.backButtonText}>Back</Text>
                  </Pressable>
                  <Pressable
                    style={styles.closeButtonHalf}
                    onPress={closeHistory}
                  >
                    <Text style={styles.closeButtonText}>Close</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <View style={styles.dialogHeader}>
                  <Text style={styles.dialogTitle} numberOfLines={1}>
                    Sales History ({days.length}{" "}
                    {days.length === 1 ? "day" : "days"})
                  </Text>
                </View>

                <ScrollView
                  style={styles.dialogScroll}
                  contentContainerStyle={styles.dialogList}
                  showsVerticalScrollIndicator
                  persistentScrollbar
                >
                  {days.length === 0 ? (
                    <Text style={styles.emptyText}>No sales yet.</Text>
                  ) : (
                    days.map((d, index) => (
                      <DayRow
                        key={d.date}
                        label={d.label}
                        count={d.sales.length}
                        total={d.total}
                        border={index < days.length - 1}
                        onPress={() => setSelectedDate(d.date)}
                      />
                    ))
                  )}
                </ScrollView>

                <Pressable style={styles.closeButton} onPress={closeHistory}>
                  <Text style={styles.closeButtonText}>Close</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Low Stock: full list (scrolls after 5 rows) */}
      <Modal
        visible={showLow}
        transparent
        animationType="fade"
        onRequestClose={() => setShowLow(false)}
      >
        <View style={styles.overlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setShowLow(false)}
          />
          <View style={styles.dialog}>
            <View style={styles.dialogHeader}>
              <Text style={styles.dialogTitle} numberOfLines={1}>
                Low Stock ({lowList.length})
              </Text>
            </View>

            <ScrollView
              style={styles.dialogScroll}
              contentContainerStyle={styles.dialogList}
              showsVerticalScrollIndicator
              persistentScrollbar
            >
              {lowList.length === 0 ? (
                <Text style={styles.emptyText}>
                  All items are well stocked.
                </Text>
              ) : (
                lowList.map((item, index) => (
                  <LowRow
                    key={item.id}
                    name={item.name}
                    stock={item.stock}
                    border={index < lowList.length - 1}
                  />
                ))
              )}
            </ScrollView>

            <Pressable
              style={styles.closeButton}
              onPress={() => setShowLow(false)}
            >
              <Text style={styles.closeButtonText}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Who Owes You: full list (scrolls after 5 rows) */}
      <Modal
        visible={showOwing}
        transparent
        animationType="fade"
        onRequestClose={() => setShowOwing(false)}
      >
        <View style={styles.overlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setShowOwing(false)}
          />
          <View style={styles.dialog}>
            <View style={styles.dialogHeader}>
              <Text style={styles.dialogTitle} numberOfLines={1}>
                Who Owes You ({owing.length})
              </Text>
            </View>

            <ScrollView
              style={styles.dialogScroll}
              contentContainerStyle={styles.dialogList}
              showsVerticalScrollIndicator
              persistentScrollbar
            >
              {owing.length === 0 ? (
                <Text style={styles.emptyText}>Nobody owes you right now.</Text>
              ) : (
                owing.map((c, index) => (
                  <OwingRow
                    key={c.id}
                    name={c.name}
                    balance={c.balance}
                    border={index < owing.length - 1}
                  />
                ))
              )}
            </ScrollView>

            <Pressable
              style={styles.closeButton}
              onPress={() => setShowOwing(false)}
            >
              <Text style={styles.closeButtonText}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Brand.background,
  },
  content: {
    padding: Spacing.three,
    paddingBottom: Spacing.five,
    gap: Spacing.three,
  },
  banner: {
    backgroundColor: Brand.primary,
    borderRadius: 20,
    padding: Spacing.four,
  },
  bannerTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: Spacing.three,
  },
  statusPill: {
    backgroundColor: "rgba(255,255,255,0.2)",
    borderRadius: 12,
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
  },
  statusPillClosed: {
    backgroundColor: "rgba(0,0,0,0.25)",
  },
  statusText: {
    color: Brand.primaryText,
    fontSize: 11,
    fontWeight: "700",
  },
  bannerDate: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 12,
    fontWeight: "600",
  },
  bannerTitle: {
    color: Brand.primaryText,
    fontSize: 24,
    fontWeight: "700",
  },
  bannerSub: {
    color: "rgba(255,255,255,0.8)",
    fontSize: 12,
    marginTop: 2,
  },
  statRow: {
    flexDirection: "row",
    gap: Spacing.two,
  },
  stat: {
    flex: 1,
    backgroundColor: Brand.card,
    borderRadius: 14,
    padding: Spacing.three,
  },
  statLabel: {
    fontSize: 11,
    color: Brand.textMuted,
    fontWeight: "600",
  },
  statValue: {
    fontSize: 20,
    fontWeight: "700",
    color: Brand.text,
    marginTop: Spacing.one,
  },
  statNote: {
    fontSize: 10,
    color: Brand.textMuted,
    marginTop: 2,
  },
  card: {
    backgroundColor: Brand.card,
    borderRadius: 16,
    padding: Spacing.three,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: Brand.text,
  },
  countBadge: {
    backgroundColor: Brand.dangerBg,
    borderRadius: 10,
    paddingHorizontal: Spacing.two,
    paddingVertical: 1,
  },
  countBadgeText: {
    color: Brand.dangerText,
    fontSize: 11,
    fontWeight: "700",
  },
  viewAll: {
    marginLeft: "auto",
  },
  viewAllText: {
    color: Brand.link,
    fontSize: 12,
    fontWeight: "700",
  },
  emptyText: {
    fontSize: 12,
    color: Brand.textMuted,
    marginTop: Spacing.two,
  },
  okText: {
    fontSize: 13,
    color: Brand.success,
    fontWeight: "600",
    marginTop: Spacing.two,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    paddingVertical: Spacing.two,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: Brand.border,
  },
  rowName: {
    flex: 1,
    fontSize: 14,
    fontWeight: "600",
    color: Brand.text,
  },
  rowValue: {
    fontSize: 12,
    fontWeight: "700",
    color: Brand.textMuted,
  },
  rowValueOut: {
    color: Brand.dangerText,
  },
  rowValueDanger: {
    fontSize: 14,
    fontWeight: "700",
    color: Brand.primary,
  },
  dayInfo: {
    flex: 1,
  },
  dayLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: Brand.text,
  },
  daySub: {
    fontSize: 11,
    color: Brand.textMuted,
    marginTop: 2,
  },
  avatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Brand.inputBg,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontWeight: "700",
    color: Brand.primary,
    fontSize: 13,
  },
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
    padding: Spacing.four,
  },
  dialog: {
    width: "100%",
    maxWidth: 360,
    maxHeight: "80%",
    backgroundColor: Brand.card,
    borderRadius: 20,
    padding: Spacing.four,
    gap: Spacing.two,
  },
  dialogHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.two,
  },
  dialogTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: "700",
    color: Brand.text,
  },
  dialogSub: {
    fontSize: 13,
    color: Brand.textMuted,
  },
  closeX: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Brand.inputBg,
    alignItems: "center",
    justifyContent: "center",
  },
  closeXText: {
    fontSize: 14,
    fontWeight: "700",
    color: Brand.text,
  },
  dialogScroll: {
    flexGrow: 0,
    flexShrink: 1,
    maxHeight: 250, // about 5 rows, then the list scrolls
    backgroundColor: Brand.inputBg,
    borderRadius: 12,
    marginTop: Spacing.one,
  },
  dialogList: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  closeButton: {
    height: 46,
    borderRadius: 12,
    backgroundColor: Brand.primary,
    alignItems: "center",
    justifyContent: "center",
    marginTop: Spacing.two,
  },
  closeButtonText: {
    color: Brand.primaryText,
    fontWeight: "700",
    fontSize: 14,
  },
  actionRow: {
    flexDirection: "row",
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  backButton: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    backgroundColor: Brand.inputBg,
    alignItems: "center",
    justifyContent: "center",
  },
  backButtonText: {
    color: Brand.text,
    fontWeight: "600",
    fontSize: 14,
  },
  closeButtonHalf: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    backgroundColor: Brand.primary,
    alignItems: "center",
    justifyContent: "center",
  },
});
