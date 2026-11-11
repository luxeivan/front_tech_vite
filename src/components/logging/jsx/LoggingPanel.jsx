import {
  Alert,
  Button,
  ConfigProvider,
  DatePicker,
  Input,
  message,
  Segmented,
  Select,
  Table,
  Tag,
  Typography,
  Pagination,
} from "antd";
import ruRU from "antd/locale/ru_RU";
import dayjs from "dayjs";
import "dayjs/locale/ru";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import * as XLSX from "xlsx";
import axios from "axios";
import { fetchAuditEvents, fetchAuditUsers } from "../js/fetchAuditLogs";
import BrandSunLoader from "../../ui/BrandSunLoader";
import styles from "../css/LoggingPanel.module.css";

const { RangePicker } = DatePicker;
dayjs.locale("ru");

const DEFAULT_PAGE_SIZE = 10;
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

const STATUS_OPTIONS = [
  { label: "Все статусы", value: "" },
  { label: "Успех", value: "success" },
  { label: "Ошибка", value: "error" },
  { label: "Инфо", value: "info" },
  { label: "Предупреждение", value: "warning" },
];

// Русские подписи статусов — из опций фильтра, чтобы везде были одинаковые.
const STATUS_RU = Object.fromEntries(
  STATUS_OPTIONS.filter((o) => o.value).map((o) => [o.value, o.label])
);

function statusRu(value) {
  return STATUS_RU[String(value || "").toLowerCase()] || "—";
}

const TN_TYPE_OPTIONS = [
  { label: "GUID ТН", value: "guid" },
  { label: "Номер ТН", value: "number" },
];

const PAGE_OPTIONS = [
  { label: "Все разделы", value: "" },
  { label: "Аварийные отключения", value: "/" },
  { label: "Плановые отключения", value: "/planned" },
  { label: "Дашборд", value: "/dashboard" },
  { label: "Дашборд ОО", value: "/dashboard-oo" },
  { label: "Модуль ПЭС", value: "/pes" },
  { label: "Журнал действий", value: "/logging" },
];

// URL-слаги после /logging → value фильтра «Раздел»
const SECTION_SLUG_TO_PAGE = {
  "": "",
  unplanned: "/",
  planned: "/planned",
  dashboard: "/dashboard",
  "dashboard-oo": "/dashboard-oo",
  pes: "/pes",
  actions: "/logging",
};

const PAGE_TO_SECTION_SLUG = {
  "": "",
  "/": "unplanned",
  "/planned": "planned",
  "/dashboard": "dashboard",
  "/dashboard-oo": "dashboard-oo",
  "/pes": "pes",
  "/logging": "actions",
};

function pageToSectionPath(pageValue) {
  const slug = PAGE_TO_SECTION_SLUG[String(pageValue || "")];
  return slug ? `/logging/${slug}` : "/logging";
}

function sectionSlugToPage(slug) {
  return SECTION_SLUG_TO_PAGE[String(slug || "").toLowerCase()] ?? "";
}

const PAGE_LABEL_MAP = {
  "/": "Аварийные отключения",
  "/planned": "Плановые отключения",
  "/dashboard": "Дашборд",
  "/dashboard-oo": "Дашборд ОО",
  "/pes": "Модуль ПЭС",
  "/logging": "Журнал действий",
};

function prettyPage(pathValue) {
  const value = String(pathValue || "").trim();
  if (!value) return "—";
  if (value.startsWith("/dashboard-oo")) return PAGE_LABEL_MAP["/dashboard-oo"];
  if (value.startsWith("/planned")) return PAGE_LABEL_MAP["/planned"];
  if (value.startsWith("/pes") || value.startsWith("/services/pes")) return PAGE_LABEL_MAP["/pes"];
  return PAGE_LABEL_MAP[value] || value;
}

function detailsAsText(row) {
  const source =
    row?.details_json !== undefined && row?.details_json !== null
      ? row.details_json
      : row?.details;
  if (source == null) return "—";
  if (typeof source === "string") return source || "—";
  try {
    return JSON.stringify(source);
  } catch {
    return String(source);
  }
}

function clipText(s, limit = 320) {
  if (!s || s.length <= limit) return s;
  return `${s.slice(0, limit)}…`;
}

function toReadableTime(v) {
  if (!v) return "—";
  try {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return String(v);
    return d.toLocaleString("ru-RU", {
      timeZone: "Europe/Moscow",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  } catch {
    return String(v);
  }
}

function formatPeriodText(period) {
  const [from, to] = Array.isArray(period) ? period : [];
  if (!from && !to) return "Показаны все записи журнала.";
  if (from && to) {
    return `Период: ${dayjs(from).format("DD.MM.YYYY HH:mm")} - ${dayjs(to).format("DD.MM.YYYY HH:mm")} (МСК).`;
  }
  if (from) return `Период: с ${dayjs(from).format("DD.MM.YYYY HH:mm")} (МСК).`;
  return `Период: до ${dayjs(to).format("DD.MM.YYYY HH:mm")} (МСК).`;
}

function statusTag(value) {
  const v = String(value || "").toLowerCase();
  if (v === "success") return <Tag color="success">Успех</Tag>;
  if (v === "error") return <Tag color="error">Ошибка</Tag>;
  if (v === "warning") return <Tag color="warning">Предупреждение</Tag>;
  if (v === "info") return <Tag color="processing">Инфо</Tag>;
  return <Tag>—</Tag>;
}

function isAutoSendRow(row) {
  const username = String(row?.username || "").trim().toLowerCase();
  const role = String(row?.role || row?.view_role || "").trim().toLowerCase();
  const page = String(row?.page || "").trim().toLowerCase();
  const action = String(row?.action || "").trim().toLowerCase();

  if (action === "send_edds_auto_ok" || action === "send_edds_auto_error") return true;
  return (
    username === "unknown" &&
    role === "system" &&
    (page === "/services/edds" || action === "edds_send")
  );
}

function createDefaultFilters() {
  return {
    username: "",
    page: "",
    period: [],
    statusEvent: "",
    tnType: "guid",
    tnValue: "",
    pesNumber: "",
    pesBranch: "",
    pesPo: "",
  };
}

function isTnPage(page) {
  return page === "/" || page === "/planned";
}

function isPesPage(page) {
  return page === "/pes";
}

// Время события в ячейке действия: ДД.ММ.ГГГГ, ЧЧ:ММ:СС (МСК).
function formatActionTime(v) {
  if (!v) return "";
  try {
    return new Date(v).toLocaleString("ru-RU", {
      timeZone: "Europe/Moscow",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  } catch {
    return String(v);
  }
}

// Служебные ключи details, которые не выводим в строке действия (есть свои колонки/заголовок).
const TN_ACTION_SKIP_KEYS = new Set([
  "ru",
  "page",
  "actor",
  "number",
  "guid",
  "tn_status",
  "status_from",
  "status_to",
  "changes",
  "note",
  "error",
  "message",
]);

// Детали одного действия: переход статуса, диффы полей (было → стало), note/error.
function tnActionDetail(eventRow) {
  const d = parseDetailsJson(eventRow) || {};
  const parts = [];
  const from = String(d.status_from || "");
  const to = String(d.status_to || "");
  if (from && to && from !== to) parts.push(`Статус: ${from} → ${to}`);
  else if (to && !from) parts.push(`Статус: ${to}`);
  if (Array.isArray(d.changes) && d.changes.length) {
    parts.push(
      d.changes
        .map((c) => `${c?.field ?? "?"}: ${c?.from ?? "—"} → ${c?.to ?? "—"}`)
        .join("; ")
    );
  } else if (d.note) {
    parts.push(String(d.note));
  }
  if (d.error) parts.push(`Ошибка: ${d.error}`);
  if (!parts.length && d.message) parts.push(String(d.message));
  if (!parts.length) {
    const rest = Object.entries(d).filter(
      ([k, v]) => !TN_ACTION_SKIP_KEYS.has(k) && v != null && v !== ""
    );
    if (rest.length) {
      parts.push(
        rest
          .map(([k, v]) =>
            typeof v === "object" ? `${k}: ${JSON.stringify(v)}` : `${k}: ${v}`
          )
          .join("; ")
      );
    }
  }
  return parts.join("\n");
}

// Статус ТН в группе — цветной тег по статусу из МОДУСа.
function tnStatusTag(status) {
  const s = String(status || "").trim();
  const low = s.toLowerCase();
  if (low === "открыта") return <Tag color="red">{s}</Tag>;
  if (low === "закрыта" || low === "запитана") return <Tag color="green">{s}</Tag>;
  if (low === "запланировано") return <Tag color="blue">{s}</Tag>;
  if (low === "удалена") return <Tag>{s}</Tag>;
  return <Tag>{s || "—"}</Tag>;
}

function parseDetailsJson(row) {
  const source = row?.details_json ?? row?.details;
  if (source == null) return null;
  if (typeof source === "object") return source;
  if (typeof source === "string" && source.trim().startsWith("{")) {
    try {
      return JSON.parse(source);
    } catch {
      return null;
    }
  }
  return null;
}

// Уникальные значения поля (branch/po) из details.pes — в строке может быть несколько ПЭС.
function pesFieldValues(row, field) {
  const pesList = parseDetailsJson(row)?.pes;
  if (!Array.isArray(pesList)) return [];
  const seen = new Set();
  const values = [];
  for (const p of pesList) {
    const v = String(p?.[field] || "").trim();
    if (!v || seen.has(v)) continue;
    seen.add(v);
    values.push(v);
  }
  return values;
}

function buildPesTimeline(allData) {
  const eventsByPes = new Map();

  for (const row of allData) {
    const details = parseDetailsJson(row);
    if (!details) continue;
    const pesList = Array.isArray(details.pes) ? details.pes : [];
    const eventTime = row?.created_at ? new Date(row.created_at).getTime() : null;
    if (!Number.isFinite(eventTime)) continue;

    for (const p of pesList) {
      const key = String(p.number || p.id || "").trim();
      if (!key) continue;
      if (!eventsByPes.has(key)) eventsByPes.set(key, []);
      eventsByPes.get(key).push({
        time: eventTime,
        timeStr: toReadableTime(row.created_at),
        action: details.action_ru || details.action || "",
        actionCode: String(details.action || "").trim().toLowerCase(),
        status: row?.status_event || "",
        result: details.result === "success" ? "Успех" : details.result === "error" ? "Ошибка" : details.result || "",
        source: details.source === "max" ? "MAX" : details.source === "web" ? "Веб" : details.source || "",
        role: row?.role || "",
        username: row?.username || "",
        pesName: p.name || "",
        pesBranch: p.branch || "",
        pesPo: p.po || "",
        destination: details.destination
          ? [details.destination.title, details.destination.address].filter(Boolean).join(", ")
          : "",
        comment: details.comment || "",
      });
    }
  }

  eventsByPes.forEach((events) => events.sort((a, b) => a.time - b.time));
  return eventsByPes;
}

function formatDurationHMS(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "";
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function findEventAfter(events, code, fromTime) {
  return events.find((e) => e.actionCode === code && e.time >= fromTime) || null;
}

function firstEventAfter(events, codes, fromTime) {
  return events
    .filter((e) => codes.includes(e.actionCode) && e.time >= fromTime)
    .sort((a, b) => a.time - b.time)[0] || null;
}

// ЧЧ:ММ:СС по переходам статусов ПЭС внутри одной группы операций.
function computePesDurations(events, exportAtMs) {
  const depart = events.find((e) => e.actionCode === "depart") || null;
  const connect = events.find((e) => e.actionCode === "connect") || null;
  const repair = events.find((e) => e.actionCode === "repair") || null;

  let tripMs = null;
  if (depart) {
    const connectAfter = connect && connect.time >= depart.time ? connect : null;
    if (connectAfter) {
      tripMs = connectAfter.time - depart.time;
    } else {
      const end = firstEventAfter(events, ["cancel", "ready", "repair"], depart.time);
      if (end) tripMs = end.time - depart.time;
    }
  }

  let workMs = null;
  if (connect) {
    const end = firstEventAfter(events, ["ready", "repair"], connect.time);
    if (end) workMs = end.time - connect.time;
  }

  let repairMs = null;
  if (repair) {
    const readyAfter = findEventAfter(events, "ready", repair.time);
    repairMs = (readyAfter ? readyAfter.time : exportAtMs) - repair.time;
  }

  return {
    trip: formatDurationHMS(tripMs),
    work: formatDurationHMS(workMs),
    repair: formatDurationHMS(repairMs),
  };
}

function formatPowerCell(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  const text = Number.isInteger(n) ? String(n) : String(n).replace(".", ",");
  return `${text} кВт`;
}

async function fetchPesUnitsLookup() {
  const base = (
    String(import.meta.env.VITE_URL_BACKEND_SERVICES || "").trim() ||
    String(import.meta.env.VITE_URL_BACKEND || "").trim()
  ).replace(/\/$/, "");
  const jwt = localStorage.getItem("jwt") || "";
  const resp = await axios.get(`${base}/services/pes/module/items`, {
    headers: jwt ? { Authorization: `Bearer ${jwt}` } : undefined,
  });
  const rows = Array.isArray(resp?.data?.items) ? resp.data.items : [];
  const map = new Map();
  rows.forEach((item) => {
    const key = String(item?.number || item?.id || "").trim();
    if (!key || map.has(key)) return;
    map.set(key, {
      powerKw: item?.powerKw ?? null,
      baseAddress: item?.baseAddress || item?.parkingAddress || item?.locationAddress || "",
    });
  });
  return map;
}

// Опции фильтров «Филиал»/«ПО» — из справочника ПЭС (те же значения, что в details.pes).
async function fetchPesOrgOptions() {
  const base = (
    String(import.meta.env.VITE_URL_BACKEND_SERVICES || "").trim() ||
    String(import.meta.env.VITE_URL_BACKEND || "").trim()
  ).replace(/\/$/, "");
  const jwt = localStorage.getItem("jwt") || "";
  const resp = await axios.get(`${base}/services/pes/module/items`, {
    headers: jwt ? { Authorization: `Bearer ${jwt}` } : undefined,
  });
  const rows = Array.isArray(resp?.data?.items) ? resp.data.items : [];
  const branchSet = new Set();
  const poSet = new Set();
  const poByBranch = new Map();
  rows.forEach((item) => {
    const branch = String(item?.branch || "").trim();
    // «-» в справочнике означает «ПО не указано» — в опции не берём.
    const rawPo = String(item?.po || "").trim();
    const po = rawPo === "-" ? "" : rawPo;
    if (branch) branchSet.add(branch);
    if (po) poSet.add(po);
    if (branch && po) {
      if (!poByBranch.has(branch)) poByBranch.set(branch, new Set());
      poByBranch.get(branch).add(po);
    }
  });
  const sortRu = (a, b) => a.localeCompare(b, "ru");
  return {
    branches: [...branchSet].sort(sortRu),
    poAll: [...poSet].sort(sortRu),
    poByBranch: new Map([...poByBranch.entries()].map(([b, s]) => [b, [...s].sort(sortRu)])),
  };
}

function exportAuditToXlsx(data, exportColumns) {
  const header = exportColumns.map((c) => c.title);
  const rows = data.map((row) =>
    exportColumns.map((c) => {
      if (c.dataIndex === "created_at") return toReadableTime(row[c.dataIndex]);
      if (c.dataIndex === "username") return isAutoSendRow(row) ? "Автоотправка" : row?.username || "—";
      if (c.dataIndex === "role") return isAutoSendRow(row) ? "system" : row?.role || "—";
      if (c.dataIndex === "status_event") return row?.status_event || "—";
      if (c.dataIndex === "page") return prettyPage(row[c.dataIndex]);
      if (c.dataIndex === "entity_id") return row?.entity_id || "—";
      if (c.dataIndex === "details") return detailsAsText(row);
      return row[c.dataIndex] || "—";
    })
  );

  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  ws["!cols"] = exportColumns.map(() => ({ wch: 20 }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Журнал");
  const ts = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `audit-export-${ts}.xlsx`);
}

function exportPesTimelineToXlsx(timeline, unitsLookup) {
  const COLS = [
    { header: "ПЭС", width: 10 },
    { header: "Название", width: 22 },
    { header: "Мощность", width: 12 },
    { header: "Место базирования", width: 32 },
    { header: "Филиал", width: 18 },
    { header: "ПО", width: 20 },
    { header: "Время", width: 20 },
    { header: "Действие (статус)", width: 22 },
    { header: "Место назначения", width: 28 },
    { header: "Время в пути", width: 14 },
    { header: "Время в работе", width: 14 },
    { header: "Время в ремонте", width: 14 },
    { header: "Источник", width: 10 },
    { header: "Роль", width: 14 },
    { header: "Пользователь", width: 24 },
    { header: "Комментарий", width: 28 },
    { header: "Статус", width: 14 },
  ];

  const wsData = [];
  const exportAtMs = Date.now();

  timeline.forEach((events, pesNumber) => {
    const unit = unitsLookup?.get?.(String(pesNumber)) || null;
    const power = formatPowerCell(unit?.powerKw);
    const baseAddress = unit?.baseAddress || "—";
    const durations = computePesDurations(events, exportAtMs);

    events.forEach((ev, index) => {
      const isFirst = index === 0;
      wsData.push([
        pesNumber,
        ev.pesName,
        power,
        baseAddress,
        ev.pesBranch,
        ev.pesPo,
        ev.timeStr,
        ev.action,
        ev.destination,
        isFirst ? durations.trip : "",
        isFirst ? durations.work : "",
        isFirst ? durations.repair : "",
        ev.source,
        ev.role,
        ev.username,
        ev.comment,
        statusRu(ev.status),
      ]);
    });

    wsData.push(new Array(COLS.length).fill(""));
  });

  if (wsData.length > 0) wsData.pop();

  const ws = XLSX.utils.aoa_to_sheet([COLS.map((c) => c.header), ...wsData]);
  ws["!cols"] = COLS.map((c) => ({ wch: c.width }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "ПЭС таймлайн");
  const ts = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `pes-timeline-${ts}.xlsx`);
}

// Выгрузка сгруппированного журнала ТН: одна строка на ТН, действия — внутри ячейки.
function exportTnGroupsToXlsx(groups) {
  const COLS = [
    { header: "ТН (№)", width: 10 },
    { header: "GUID", width: 38 },
    { header: "Последнее событие", width: 20 },
    { header: "Статус ТН", width: 14 },
    { header: "Действий", width: 10 },
    { header: "Действия", width: 90 },
  ];

  const rows = groups.map((g) => {
    const actions = Array.isArray(g.actions) ? g.actions : [];
    const actionsText = actions
      .map((a) => {
        const title = parseDetailsJson(a)?.ru || a.action || "";
        const detail = tnActionDetail(a);
        return `${toReadableTime(a.created_at)} — ${title}${detail ? ` (${detail.replace(/\n/g, "; ")})` : ""}`;
      })
      .join("\n");
    return [
      g.number || "",
      g.guid || String(g.tn_key || "").replace(/^[a-z]+:/i, ""),
      toReadableTime(g.last_at),
      g.status || "",
      actions.length,
      actionsText,
    ];
  });

  const ws = XLSX.utils.aoa_to_sheet([COLS.map((c) => c.header), ...rows]);
  ws["!cols"] = COLS.map((c) => ({ wch: c.width }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "ТН журнал");
  const ts = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `audit-tn-${ts}.xlsx`);
}

function buildRequestFilters(filters, pagination) {
  const [from, to] = Array.isArray(filters.period) ? filters.period : [];
  const shouldFilterTn = isTnPage(filters.page);
  const shouldFilterPes = isPesPage(filters.page);
  return {
    page: pagination.page,
    pageSize: pagination.pageSize,
    // На /logging/pes эти фильтры скрыты в UI — не отправляем и их значения.
    username: shouldFilterPes ? "" : String(filters.username || "").trim(),
    pagePath: String(filters.page || "").trim(),
    from: from && dayjs.isDayjs(from) ? from.toISOString() : "",
    to: to && dayjs.isDayjs(to) ? to.toISOString() : "",
    statusEvent: shouldFilterPes ? "" : String(filters.statusEvent || "").trim(),
    tnType: shouldFilterTn ? String(filters.tnType || "").trim() : "",
    tnValue: shouldFilterTn ? String(filters.tnValue || "").trim() : "",
    search: shouldFilterPes ? String(filters.pesNumber || "").trim() : "",
    branch: shouldFilterPes ? String(filters.pesBranch || "").trim() : "",
    po: shouldFilterPes ? String(filters.pesPo || "").trim() : "",
    // Аварийные/Плановые — сервер группирует события по ТН (одна строка = ТН).
    groupBy: shouldFilterTn ? "tn" : "",
  };
}

function normalizeUserOptions(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const seen = new Set();
  const options = [];

  for (const item of list) {
    const username =
      typeof item === "string"
        ? item.trim()
        : String(item?.username || item?.name || "").trim();
    if (!username) continue;
    const key = username.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const email =
      typeof item === "string" ? "" : String(item?.email || "").trim();
    const displayName =
      typeof item === "string" ? username : String(item?.displayName || item?.label || username).trim();

    options.push({
      value: username,
      search: `${displayName} ${username} ${email}`.toLowerCase(),
      label: (
        <div className={styles.userOption}>
          <div>{displayName}</div>
          {displayName !== username ? <div className={styles.userEmail}>{username}</div> : null}
          {email ? <div className={styles.userEmail}>{email}</div> : null}
        </div>
      ),
    });
  }

  return options;
}

export default function LoggingPanel() {
  const navigate = useNavigate();
  const { section: sectionSlug } = useParams();
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState([]);
  const [errorText, setErrorText] = useState("");
  const [filters, setFilters] = useState(() => ({
    ...createDefaultFilters(),
    page: sectionSlugToPage(sectionSlug),
  }));
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    total: 0,
  });
  const [userOptions, setUserOptions] = useState([]);
  const [userLoading, setUserLoading] = useState(false);
  const [pesOrgOptions, setPesOrgOptions] = useState({
    branches: [],
    poAll: [],
    poByBranch: new Map(),
  });
  const [tableScrollY, setTableScrollY] = useState(() => {
    if (typeof window === "undefined") return 420;
    return Math.max(320, window.innerHeight - 420);
  });
  const [viewportWidth, setViewportWidth] = useState(() => {
    if (typeof window === "undefined") return 1440;
    return window.innerWidth;
  });
  const isFirstAutoApplyRef = useRef(true);
  const userSearchTimerRef = useRef(null);
  const userSearchSeqRef = useRef(0);
  const [exporting, setExporting] = useState(false);
  const [messageApi, messageContextHolder] = message.useMessage();
  const loadUsers = useCallback(
    async (query = "") => {
      const seq = userSearchSeqRef.current + 1;
      userSearchSeqRef.current = seq;
      const jwt = localStorage.getItem("jwt") || "";
      const params = {
        query: String(query || "").trim(),
        limit: 50,
      };
      setUserLoading(true);
      try {
        const resp = await fetchAuditUsers(params, jwt);
        if (seq !== userSearchSeqRef.current) return;
        const list = Array.isArray(resp?.data) ? resp.data : [];
        setUserOptions(normalizeUserOptions(list));
      } catch {
        if (seq !== userSearchSeqRef.current) return;
        setUserOptions([]);
      } finally {
        if (seq === userSearchSeqRef.current) setUserLoading(false);
      }
    },
    []
  );

  const scheduleLoadUsers = useCallback(
    (query = "") => {
      window.clearTimeout(userSearchTimerRef.current);
      userSearchTimerRef.current = window.setTimeout(() => {
        loadUsers(query);
      }, 250);
    },
    [loadUsers]
  );

  const load = useCallback(
    async (nextFilters, nextPagination, { silent = false } = {}) => {
      const jwt = localStorage.getItem("jwt") || "";
      const requestFilters = buildRequestFilters(nextFilters, nextPagination);
      if (!silent) setLoading(true);
      setErrorText("");

      try {
        const eventsResp = await fetchAuditEvents(requestFilters, jwt);

        const data = Array.isArray(eventsResp?.data) ? eventsResp.data : [];
        const meta = eventsResp?.meta || {};
        setRows(data);
        setPagination((prev) => ({
          ...prev,
          page: Number(meta.page) || nextPagination.page,
          pageSize: Number(meta.pageSize) || nextPagination.pageSize,
          total: Number(meta.total) || 0,
        }));
        if (eventsResp?.ok === false) {
          setErrorText(String(eventsResp?.message || "Не удалось получить данные журнала"));
        }
      } catch (e) {
        const netCode = e?.code || e?.cause?.code || "";
        const isNetworkDown =
          netCode === "ERR_NETWORK" ||
          netCode === "ECONNREFUSED" ||
          String(e?.message || "").toLowerCase().includes("network error");
        const msg = isNetworkDown
          ? "Нет соединения с backend (/services). Проверь, что back_tech запущен."
          : e?.response?.data?.message ||
            e?.response?.data?.error ||
            e?.message ||
            "Не удалось загрузить журнал";
        setErrorText(String(msg));
        if (!silent) setRows([]);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    load(filters, pagination);
    loadUsers("");
    fetchPesOrgOptions()
      .then(setPesOrgOptions)
      .catch(() => {});
    return () => window.clearTimeout(userSearchTimerRef.current);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const update = () => {
      setTableScrollY(Math.max(320, window.innerHeight - 420));
      setViewportWidth(window.innerWidth);
    };
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  const isLaptop15 = viewportWidth <= 1512;
  const isWideDesktop = viewportWidth >= 1850;

  const columnSizes = useMemo(() => {
    if (isLaptop15) {
      return {
        time: 145,
        user: 180,
        role: 90,
        status: 100,
        page: 170,
        entity: 200,
        branch: 150,
        po: 160,
        detailsLimit: 700,
      };
    }
    if (isWideDesktop) {
      return {
        time: 180,
        user: 220,
        role: 95,
        status: 110,
        page: 230,
        entity: 260,
        branch: 180,
        po: 190,
        detailsLimit: 1200,
      };
    }
    return {
      time: 160,
      user: 200,
      role: 95,
      status: 105,
      page: 200,
      entity: 230,
      branch: 165,
      po: 175,
      detailsLimit: 900,
    };
  }, [isLaptop15, isWideDesktop]);

  useEffect(() => {
    if (isFirstAutoApplyRef.current) {
      isFirstAutoApplyRef.current = false;
      return;
    }
    const timer = setTimeout(() => {
      load(filters, pagination);
    }, 300);
    return () => clearTimeout(timer);
  }, [filters, pagination.page, pagination.pageSize, load]);

  const updateFilters = (updater) => {
    setPagination((prev) => ({ ...prev, page: 1 }));
    setFilters(updater);
  };

  // URL → фильтр «Раздел» (кнопки «назад/вперёд», прямой переход)
  useEffect(() => {
    const pageFromUrl = sectionSlugToPage(sectionSlug);
    setFilters((s) => {
      if (s.page === pageFromUrl) return s;
      return {
        ...s,
        page: pageFromUrl,
        tnValue: isTnPage(pageFromUrl) ? s.tnValue : "",
        pesNumber: isPesPage(pageFromUrl) ? s.pesNumber : "",
        pesBranch: isPesPage(pageFromUrl) ? s.pesBranch : "",
        pesPo: isPesPage(pageFromUrl) ? s.pesPo : "",
      };
    });
    setPagination((prev) => (prev.page === 1 ? prev : { ...prev, page: 1 }));
  }, [sectionSlug]);

  const resetFilters = async () => {
    const next = createDefaultFilters();
    setPagination((prev) => ({ ...prev, page: 1, pageSize: DEFAULT_PAGE_SIZE }));
    setFilters(next);
    navigate("/logging", { replace: true });
    await loadUsers("");
  };

  const handleExportAll = async () => {
    if (exporting) return;

    const [periodFrom, periodTo] = Array.isArray(filters.period) ? filters.period : [];
    const hasPeriod = Boolean(periodFrom || periodTo);
    if (isPesPage(filters.page) && !hasPeriod) {
      messageApi.warning("Сначала выберите период для выгрузки.");
      return;
    }

    setExporting(true);
    const jwt = localStorage.getItem("jwt") || "";
    const PAGE_SIZE = 100;
    let allData = [];
    let page = 1;
    let hasMore = true;

    try {
      while (hasMore) {
        const reqFilters = buildRequestFilters(filters, { page, pageSize: PAGE_SIZE });
        const resp = await fetchAuditEvents(reqFilters, jwt);
        const data = Array.isArray(resp?.data) ? resp.data : [];
        const meta = resp?.meta || {};
        allData = allData.concat(data);
        const total = Number(meta.total) || 0;
        hasMore = data.length === PAGE_SIZE && allData.length < total;
        page += 1;
      }

      if (allData.length === 0) {
        alert("Нет данных для выгрузки по выбранным фильтрам.");
        return;
      }

      const isPes = isPesPage(filters.page);
      const isTn = isTnPage(filters.page);

      if (isPes) {
        const timeline = buildPesTimeline(allData);
        if (timeline.size === 0) {
          alert("Нет данных по ПЭС для выгрузки.");
          return;
        }
        const unitsLookup = await fetchPesUnitsLookup().catch(() => new Map());
        exportPesTimelineToXlsx(timeline, unitsLookup);
      } else if (isTn) {
        // allData — уже сгруппированы по ТН (groupBy=tn в buildRequestFilters).
        exportTnGroupsToXlsx(allData);
      } else {
        const exportColumns = [
          { title: "Время", dataIndex: "created_at" },
          { title: "Пользователь", dataIndex: "username" },
          { title: "Роль", dataIndex: "role" },
          { title: "Статус", dataIndex: "status_event" },
          { title: "Раздел", dataIndex: "page" },
          { title: "ID / ТН", dataIndex: "entity_id" },
          { title: "Детали", dataIndex: "details" },
        ];
        exportAuditToXlsx(allData, exportColumns);
      }
    } catch (e) {
      const msg = e?.response?.data?.message || e?.message || "Ошибка выгрузки";
      alert(`Ошибка выгрузки: ${msg}`);
    } finally {
      setExporting(false);
    }
  };

  const handlePageChange = (page) => {
    navigate(pageToSectionPath(page));
  };

  const pesBranchOptions = useMemo(
    () => pesOrgOptions.branches.map((value) => ({ value, label: value })),
    [pesOrgOptions]
  );

  // При выбранном филиале ПО ограничиваем его ПО; без филиала — все ПО.
  const pesPoOptions = useMemo(() => {
    const list = filters.pesBranch
      ? pesOrgOptions.poByBranch.get(filters.pesBranch) || []
      : pesOrgOptions.poAll;
    return list.map((value) => ({ value, label: value }));
  }, [filters.pesBranch, pesOrgOptions]);

  const handlePesBranchChange = (value) => {
    updateFilters((s) => ({ ...s, pesBranch: value || "", pesPo: "" }));
  };

  const tableLoading = loading
    ? {
        indicator: (
          <div className={styles.loaderBox}>
            <BrandSunLoader size={42} text="Загружаем журнал" />
          </div>
        ),
      }
    : false;

  const columns = useMemo(() => {
    const isPes = isPesPage(filters.page);
    const isTn = isTnPage(filters.page);

    // Аварийные/Плановые: одна строка = ТН (серверная группировка groupBy=tn).
    if (isTn) {
      return [
        {
          title: "Время",
          dataIndex: "last_at",
          key: "last_at",
          width: columnSizes.time,
          render: (v) => toReadableTime(v),
        },
        {
          title: "ТН",
          dataIndex: "tn_key",
          key: "tn",
          width: columnSizes.entity,
          render: (_, row) => {
            const fallback = String(row?.tn_key || "").replace(/^(guid|id|row):/i, "");
            const sub = String(row?.guid || fallback || "");
            return (
              <div className={styles.tnCell}>
                <div className={styles.tnNumber}>{row?.number || "—"}</div>
                {sub ? <div className={styles.tnGuid}>{sub}</div> : null}
              </div>
            );
          },
        },
        {
          title: "Статус",
          dataIndex: "status",
          key: "status",
          width: columnSizes.status,
          render: (v) => tnStatusTag(v),
        },
        {
          title: "Действия",
          dataIndex: "actions",
          key: "actions",
          render: (_, row) => {
            const actions = Array.isArray(row?.actions) ? row.actions : [];
            if (!actions.length) return "—";
            return (
              <div className={styles.tnActions}>
                {actions.map((a, idx) => {
                  const detail = tnActionDetail(a);
                  const user = isAutoSendRow(a) ? "Автоотправка" : a?.username || "";
                  const showUser = user && user !== "МОДУС";
                  return (
                    <div
                      key={String(a?.documentId || a?.id || idx)}
                      className={styles.tnActionItem}
                    >
                      <div className={styles.tnActionHead}>
                        <span className={styles.tnActionTime}>
                          {formatActionTime(a?.created_at)}
                        </span>
                        <span className={styles.tnActionTitle}>
                          {parseDetailsJson(a)?.ru || a?.action || "—"}
                        </span>
                        {String(a?.status_event || "").toLowerCase() === "error" ? (
                          <Tag color="error">Ошибка</Tag>
                        ) : null}
                      </div>
                      {detail ? (
                        <div className={styles.tnActionDetail}>{detail}</div>
                      ) : null}
                      {showUser ? (
                        <div className={styles.tnActionMeta}>{user}</div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            );
          },
        },
      ];
    }

    const pesValuesColumn = (title, key, field, width) => ({
      title,
      dataIndex: key,
      key,
      width,
      render: (_, row) => {
        const values = pesFieldValues(row, field);
        return values.length ? values.join(", ") : "—";
      },
    });

    return [
      {
        title: "Время",
        dataIndex: "created_at",
        key: "created_at",
        width: columnSizes.time,
        render: (v) => toReadableTime(v),
      },
      {
        title: "Пользователь",
        dataIndex: "username",
        key: "username",
        width: columnSizes.user,
        render: (_, row) => {
          const isAutoSend = isAutoSendRow(row);

          return (
            <div
              className={
                isAutoSend
                  ? `${styles.userOption} ${styles.autoSendUser}`
                  : styles.userOption
              }
            >
              <div>{isAutoSend ? "Автоотправка" : row?.username || "—"}</div>
              {row?.email && !isAutoSend ? (
                <div className={styles.userEmail}>{row.email}</div>
              ) : null}
            </div>
          );
        },
      },
      {
        title: "Роль",
        dataIndex: "role",
        key: "role",
        width: columnSizes.role,
        render: (v, row) =>
          isAutoSendRow(row) ? <Tag color="cyan">system</Tag> : <Tag>{v || "—"}</Tag>,
      },
      // В разделе «Модуль ПЭС» статус и ID/ТН заменяем на Филиал/ПО (в выгрузке без изменений).
      ...(isPes
        ? [
            pesValuesColumn("Филиал", "pes_branch", "branch", columnSizes.branch),
            pesValuesColumn("ПО", "pes_po", "po", columnSizes.po),
          ]
        : [
            {
              title: "Статус",
              dataIndex: "status_event",
              key: "status_event",
              width: columnSizes.status,
              render: (v) => statusTag(v),
            },
          ]),
      {
        title: "Раздел",
        dataIndex: "page",
        key: "page",
        width: columnSizes.page,
        render: (v) => prettyPage(v),
      },
      ...(isPes
        ? []
        : [
            {
              title: "ID / ТН",
              dataIndex: "entity_id",
              key: "entity_id",
              width: columnSizes.entity,
              render: (v) => v || "—",
            },
          ]),
      {
        title: "Детали",
        dataIndex: "details",
        key: "details",
        render: (_, row) => (
          <Typography.Text className={styles.detailsText}>
            {clipText(detailsAsText(row), columnSizes.detailsLimit)}
          </Typography.Text>
        ),
      },
    ];
  }, [columnSizes, filters.page]);

  return (
    <ConfigProvider locale={ruRU}>
      {messageContextHolder}
      <div className={styles.root}>
        <div className={styles.header}>
          <h2 className={styles.headerTitle}>Журнал действий</h2>
          <Button
            type="primary"
            onClick={handleExportAll}
            loading={exporting}
            disabled={loading}
          >
            {exporting ? "Выгружаем..." : "Выгрузить в Excel"}
          </Button>
        </div>
        {errorText && <Alert type="error" showIcon message={errorText} />}

        <Alert type="info" showIcon message={formatPeriodText(filters.period)} />

        <div className={styles.filtersCard}>
          <div className={styles.filtersRow}>
            <RangePicker
              className={styles.periodPicker}
              value={Array.isArray(filters.period) && filters.period.length ? filters.period : null}
              showTime
              allowEmpty={[true, true]}
              format="DD.MM.YYYY HH:mm"
              placeholder={["с", "по"]}
              onChange={(value) => updateFilters((s) => ({ ...s, period: value || [] }))}
            />

            {/* /logging/pes: фильтры «Статус» и «Пользователь» убраны по задаче, остаются в других разделах. */}
            {!isPesPage(filters.page) && (
              <>
                <Select
                  className={styles.statusSelect}
                  value={filters.statusEvent}
                  options={STATUS_OPTIONS}
                  popupMatchSelectWidth={false}
                  onChange={(v) => updateFilters((s) => ({ ...s, statusEvent: v }))}
                />

                <Select
                  showSearch
                  allowClear
                  className={styles.userSelect}
                  placeholder="Пользователь"
                  popupMatchSelectWidth={false}
                  value={filters.username || undefined}
                  options={userOptions}
                  filterOption={false}
                  onFocus={() => loadUsers(filters.username)}
                  onSearch={scheduleLoadUsers}
                  onChange={(v) => updateFilters((s) => ({ ...s, username: v || "" }))}
                  suffixIcon={userLoading ? <BrandSunLoader size={18} /> : undefined}
                  notFoundContent={
                    userLoading ? (
                      <div className={styles.selectLoader}>
                        <BrandSunLoader size={28} text="Ищем" />
                      </div>
                    ) : (
                      "Нет данных"
                    )
                  }
                />
              </>
            )}

            {isTnPage(filters.page) && (
              <>
                <Segmented
                  value={filters.tnType}
                  options={TN_TYPE_OPTIONS}
                  onChange={(v) => updateFilters((s) => ({ ...s, tnType: String(v) }))}
                />
                <Input
                  className={styles.tnInput}
                  allowClear
                  placeholder={filters.tnType === "number" ? "№ ТН…" : "GUID ТН…"}
                  value={filters.tnValue}
                  onChange={(e) => updateFilters((s) => ({ ...s, tnValue: e.target.value }))}
                />
              </>
            )}

            {isPesPage(filters.page) && (
              <>
                <Input
                  className={styles.pesInput}
                  allowClear
                  placeholder="№ ПЭС…"
                  value={filters.pesNumber}
                  onChange={(e) => updateFilters((s) => ({ ...s, pesNumber: e.target.value }))}
                />
                <Select
                  className={styles.orgSelect}
                  allowClear
                  showSearch
                  placeholder="Все филиалы"
                  popupMatchSelectWidth={false}
                  value={filters.pesBranch || undefined}
                  options={pesBranchOptions}
                  onChange={handlePesBranchChange}
                />
                <Select
                  className={styles.orgSelect}
                  allowClear
                  showSearch
                  placeholder="Все ПО"
                  popupMatchSelectWidth={false}
                  value={filters.pesPo || undefined}
                  options={pesPoOptions}
                  onChange={(v) => updateFilters((s) => ({ ...s, pesPo: v || "" }))}
                />
              </>
            )}

            <Select
              className={styles.sectionSelect}
              value={filters.page}
              options={PAGE_OPTIONS}
              popupMatchSelectWidth={false}
              onChange={handlePageChange}
            />

            <Button onClick={resetFilters} disabled={loading}>
              Сбросить
            </Button>
          </div>
        </div>

        <div className={styles.tableWrap}>
          <Table
            rowKey={(row) =>
              String(
                row?.tn_key ||
                  row?.documentId ||
                  row?.id ||
                  `${row?.created_at || "na"}-${row?.username || "na"}-${row?.action || "na"}-${row?.entity_id || "na"}`
              )
            }
            loading={tableLoading}
            columns={columns}
            dataSource={rows}
            pagination={false}
            scroll={isLaptop15 ? { x: 1150, y: tableScrollY } : { y: tableScrollY }}
            tableLayout="fixed"
            style={{ width: "100%" }}
            size="small"
            locale={{ emptyText: "Нет данных по выбранным фильтрам" }}
          />
          <div className={styles.paginationWrap}>
            <Pagination
              align="center"
              total={pagination.total}
              current={pagination.page}
              pageSize={pagination.pageSize}
              pageSizeOptions={PAGE_SIZE_OPTIONS}
              showSizeChanger
              onChange={(page, pageSize) =>
                setPagination((prev) => ({ ...prev, page, pageSize }))
              }
              showTotal={(total, range) =>
                isTnPage(filters.page)
                  ? `${range[0]}-${range[1]} из ${total} ТН`
                  : `${range[0]}-${range[1]} из ${total} записей`
              }
            />
          </div>
        </div>
      </div>
    </ConfigProvider>
  );
}
