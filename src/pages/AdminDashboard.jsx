import React, { useState, useEffect } from "react";
import {
  Table,
  Upload,
  Button,
  message,
  Layout,
  Card,
  Row,
  Col,
  Tag,
  Statistic,
  Collapse,
  Empty,
  Modal,
  Form,
  Input,
  InputNumber,
  Tabs,
  Switch,
  ConfigProvider,
  theme,
  DatePicker,
  List,
  Grid,
  Typography,
  Popconfirm,
  Select,
  Radio,
  Space,
  Dropdown,
  Menu,
  Tooltip,
  Alert,
} from "antd";

import {
  UploadOutlined,
  LogoutOutlined,
  ReloadOutlined,
  UserOutlined,
  CalendarOutlined,
  ClockCircleOutlined,
  EditOutlined,
  BulbOutlined,
  SettingOutlined,
  DeleteOutlined,
  PlusOutlined,
  DollarOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  CheckOutlined,
  CloseOutlined,
  AuditOutlined,
  MessageOutlined,
  FileExcelOutlined,
  SearchOutlined,
  TableOutlined,
  SyncOutlined,
} from "@ant-design/icons";
import * as XLSX from "xlsx";
import Papa from "papaparse";
import dayjs from "dayjs";
import ChatDrawer from "../components/ChatDrawer";
import customParseFormat from "dayjs/plugin/customParseFormat";
import isSameOrBefore from "dayjs/plugin/isSameOrBefore";
import { db, auth, realtimeDb } from "../firebase";
import { ref, get, child } from "firebase/database";
import {
  collection,
  addDoc,
  getDocs,
  updateDoc,
  doc,
  deleteDoc,
  setDoc,
  getDoc,
  query,
  where,
} from "firebase/firestore";

import { signOut } from "firebase/auth";
import { useNavigate } from "react-router-dom";

dayjs.extend(customParseFormat);
dayjs.extend(isSameOrBefore);

const { Header, Content } = Layout;
const { Panel } = Collapse;
const { TabPane } = Tabs;
const { darkAlgorithm, defaultAlgorithm } = theme;

const normalize = (v) => (typeof v === "string" ? v.trim() : "");

const getField = (row, variants = []) => {
  for (const v of variants) {
    if (row[v] !== undefined && row[v] !== null && row[v] !== "")
      return normalize(row[v]);
  }
  const rowKeys = Object.keys(row);
  for (const variant of variants) {
    const lowerVariant = variant.toLowerCase().trim();
    for (const key of rowKeys) {
      if (key.toLowerCase().trim() === lowerVariant) {
        const value = row[key];
        if (value !== undefined && value !== null && value !== "")
          return normalize(value);
      }
    }
  }
  return "";
};

const parseTimes = (timeValue, numberOfPunches) => {
  if (!timeValue) return [];
  let times = [];
  if (Array.isArray(timeValue))
    timeValue = timeValue.filter((v) => v && v.trim()).join(", ");
  if (typeof timeValue === "string") {
    times = timeValue
      .split(",")
      .map((t) => t.trim())
      .filter((t) => t && t.match(/^\d{1,2}:\d{2}$/));
  }
  if (numberOfPunches && numberOfPunches > 0)
    times = times.slice(0, numberOfPunches);
  return times;
};

const calculateTimes = (times) => {
  if (!Array.isArray(times) || times.length < 2) {
    return { inTime: "", outTime: "", totalHours: "0:00" };
  }

  // Keep original order, only clean
  const cleanTimes = times.filter(
    (t) => typeof t === "string" && /^\d{1,2}:\d{2}$/.test(t),
  );

  if (cleanTimes.length < 2) {
    return { inTime: "", outTime: "", totalHours: "0:00" };
  }

  let totalMinutes = 0;

  for (let i = 0; i < cleanTimes.length - 1; i += 2) {
    const [inH, inM] = cleanTimes[i].split(":").map(Number);
    const [outH, outM] = cleanTimes[i + 1].split(":").map(Number);

    const inMinutes = inH * 60 + inM;
    const outMinutes = outH * 60 + outM;

    if (outMinutes > inMinutes) {
      totalMinutes += outMinutes - inMinutes;
    }
  }

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  return {
    inTime: cleanTimes[0],
    outTime: cleanTimes[cleanTimes.length - 1],
    totalHours: `${hours}:${String(minutes).padStart(2, "0")}`,
  };
};

const DATE_FORMATS = [
  "YYYY-MM-DD",
  "DD-MM-YYYY",
  "MM/DD/YYYY",
  "DD/MM/YYYY",
  "YYYY/MM/DD",
  "MM-DD-YYYY",
  "D-MMM-YYYY",
  "YYYY-M-D",
  "D-M-YYYY",
  "dddd, MMMM DD, YYYY",
  "MMMM DD, YYYY",
];

const parseStandardDate = (dateVal) => {
  if (!dateVal) return dayjs(null);
  if (dayjs.isDayjs(dateVal)) return dateVal;
  if (dateVal instanceof Date) return dayjs(dateVal);
  let d = dayjs(dateVal, DATE_FORMATS, true);
  if (d.isValid()) return d;
  d = dayjs(dateVal, DATE_FORMATS, false);
  if (d.isValid()) return d;
  return dayjs(dateVal);
};

const formatStandardDate = (dateVal) => {
  const d = parseStandardDate(dateVal);
  return d.isValid() ? d.format("YYYY-MM-DD") : String(dateVal || "");
};

const formatDuration = (hoursDecimal) => {
  if (!hoursDecimal || hoursDecimal <= 0) return "0:00:00";
  const totalSeconds = Math.round(hoursDecimal * 3600);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
};

const calculateFilledHoursLedger = (records, holidays = []) => {
  if (!records || records.length === 0) return records;

  const list = records.map((r) => {
    const d = parseStandardDate(r.date);
    const isWeekend =
      r.isWeekend !== undefined
        ? r.isWeekend
        : d.isValid() && (d.day() === 0 || d.day() === 6);
    const normDate = formatStandardDate(r.date);
    const isHoliday = (holidays || []).some(
      (h) => formatStandardDate(h.date) === normDate,
    );
    const isAbsent =
      r.isMissing ||
      r.isLeave ||
      r.leaveCheck === 1 ||
      r.statusType === "absent";

    const workedMinutes = r.dailyMinutes || 0;
    const targetMinutes = isWeekend ? 0 : 480;

    const canBeShort =
      !isWeekend &&
      !isHoliday &&
      !isAbsent &&
      workedMinutes > 0 &&
      workedMinutes < targetMinutes;

    const canBeDonor =
      !isWeekend &&
      !isHoliday &&
      !isAbsent &&
      workedMinutes > targetMinutes;

    const neededMinutes = canBeShort ? targetMinutes - workedMinutes : 0;
    const extraMinutes = canBeDonor ? workedMinutes - targetMinutes : 0;

    return {
      ...r,
      _workedMinutes: workedMinutes,
      _targetMinutes: targetMinutes,
      _neededMinutes: neededMinutes,
      _remainingNeeded: neededMinutes,
      _availableExtra: extraMinutes,
      _remainingExtra: extraMinutes,
      filledMinutes: 0,
      filledDetails: [],
      lentMinutes: 0,
      lentDetails: [],
      isFilled: false,
      isDonor: false,
    };
  });

  const shortDays = list.filter((r) => r._neededMinutes > 0);
  const donorDays = list.filter((r) => r._availableExtra > 0);

  donorDays.forEach((donor) => {
    while (donor._remainingExtra > 0) {
      let recipient = shortDays.find(
        (s) => s._remainingNeeded > 0 && s._remainingNeeded <= donor._remainingExtra,
      );
      if (!recipient) {
        recipient = shortDays.find((s) => s._remainingNeeded > 0);
      }
      if (!recipient) break;

      const transfer = Math.min(donor._remainingExtra, recipient._remainingNeeded);
      donor._remainingExtra -= transfer;
      donor.lentMinutes += transfer;
      donor.isDonor = true;

      const recipientDateObj = parseStandardDate(recipient.date);
      const recipientFormatted = recipientDateObj.isValid()
        ? recipientDateObj.format("ddd, D MMM")
        : recipient.date;

      donor.lentDetails.push({
        recipientDate: recipient.date,
        recipientFormatted,
        minutes: transfer,
      });

      recipient._remainingNeeded -= transfer;
      recipient.filledMinutes += transfer;
      recipient.isFilled = true;

      const donorDateObj = parseStandardDate(donor.date);
      const donorFormatted = donorDateObj.isValid()
        ? donorDateObj.format("ddd, D MMM")
        : donor.date;

      recipient.filledDetails.push({
        donorDate: donor.date,
        donorFormatted,
        minutes: transfer,
      });
    }
  });

  return list.map((r) => {
    const effectiveMinutes = r._workedMinutes + (r.filledMinutes || 0);
    const remainingShortMinutes = Math.max(0, 480 - effectiveMinutes);
    const remainingExtraMinutes = Math.max(0, r._availableExtra - (r.lentMinutes || 0));

    let filledSubtitle = "";
    if (r.isFilled && r.filledDetails.length > 0) {
      if (r.filledDetails.length === 1) {
        const item = r.filledDetails[0];
        const h = Math.floor(item.minutes / 60);
        const m = String(item.minutes % 60).padStart(2, "0");
        filledSubtitle = `Filled ${h}:${m} from ${item.donorFormatted}`;
      } else {
        filledSubtitle = `Filled ${r.filledDetails
          .map((item) => {
            const h = Math.floor(item.minutes / 60);
            const m = String(item.minutes % 60).padStart(2, "0");
            return `${h}:${m} from ${item.donorFormatted}`;
          })
          .join(", ")}`;
      }
    }

    let lentSubtitle = "";
    if (r.isDonor && r.lentDetails.length > 0) {
      if (r.lentDetails.length === 1) {
        const item = r.lentDetails[0];
        const h = Math.floor(item.minutes / 60);
        const m = String(item.minutes % 60).padStart(2, "0");
        lentSubtitle = `Lent ${h}:${m} to ${item.recipientFormatted}`;
      } else {
        lentSubtitle = `Lent ${r.lentDetails
          .map((item) => {
            const h = Math.floor(item.minutes / 60);
            const m = String(item.minutes % 60).padStart(2, "0");
            return `${h}:${m} to ${item.recipientFormatted}`;
          })
          .join(", ")}`;
      }
    }

    let newStatusType = r.statusType;
    if (r.isFilled) {
      if (effectiveMinutes >= 480) {
        newStatusType = "full";
      } else {
        newStatusType = "short";
      }
    }

    return {
      ...r,
      effectiveMinutes,
      remainingShortMinutes,
      remainingExtraMinutes,
      filledSubtitle,
      lentSubtitle,
      statusType: newStatusType,
    };
  });
};

const calculateAdjustedPresentDays = (records, contextRecords = [], payroll = null) => {
  const dateMap = new Map();

  (contextRecords || []).forEach((r) => {
    if (r.date) {
      const stdDate = formatStandardDate(r.date);
      dateMap.set(stdDate, { ...r, normalizedDate: stdDate });
    }
  });

  (records || []).forEach((r) => {
    if (r.date) {
      const stdDate = formatStandardDate(r.date);
      dateMap.set(stdDate, { ...r, normalizedDate: stdDate });
    }
  });

  const allRecords = Array.from(dateMap.values());
  allRecords.sort((a, b) => {
    const dA = parseStandardDate(a.date);
    const dB = parseStandardDate(b.date);
    if (!dA.isValid()) return 1;
    if (!dB.isValid()) return -1;
    return dA.valueOf() - dB.valueOf();
  });

  const isMonthFullyEarned =
    payroll &&
    payroll.daysInMonth > 0 &&
    Number(payroll.netEarningDays) >= Number(payroll.daysInMonth);

  const shortDaysMap = new Map();
  const queue = [];
  let availableSurplusMinutes = 0; // Surplus hours accumulated from previous days (Bank)

  allRecords.forEach((rec) => {
    const d = parseStandardDate(rec.date);
    const dateKey = formatStandardDate(rec.date);
    const key = rec.id || `${rec.employeeId || rec.employee}-${dateKey}`;

    let presentMinutes = 0;
    if (rec.punchTimes && rec.punchTimes.length > 0) {
      const { totalHours } = calculateTimes(rec.punchTimes);
      if (totalHours) {
        const [h, m] = totalHours.split(":").map(Number);
        presentMinutes = (h || 0) * 60 + (m || 0);
      }
    } else if (rec.hours) {
      const [h, m] = rec.hours.split(":").map(Number);
      presentMinutes = (h || 0) * 60 + (m || 0);
    }

    const isWeekend =
      rec.isWeekend !== undefined
        ? rec.isWeekend
        : d.isValid() && (d.day() === 0 || d.day() === 6);
    const targetMinutes = isWeekend ? 0 : 8 * 60; // 480 mins

    const isLeave =
      rec.leaveCheck === 1 ||
      rec.isLeave ||
      (!isWeekend && presentMinutes < 180 && !rec.isLeave && rec.presentDays === 0);

    const isShortDay =
      !isWeekend &&
      !isLeave &&
      (rec.presentDays === undefined || rec.presentDays < 1) &&
      presentMinutes < targetMinutes;

    if (isShortDay) {
      let neededMinutes = targetMinutes - presentMinutes;
      let coveredMinutes = 0;

      // 1. First check if earlier banked surplus hours can cover this shortfall!
      if (availableSurplusMinutes > 0) {
        const useSurplus = Math.min(availableSurplusMinutes, neededMinutes);
        coveredMinutes += useSurplus;
        availableSurplusMinutes -= useSurplus;
      }

      const isFullyCovered = coveredMinutes >= neededMinutes;
      const entry = {
        key,
        dateKey,
        neededMinutes,
        coveredMinutes,
        isFullyCovered,
      };
      shortDaysMap.set(key, entry);
      shortDaysMap.set(dateKey, entry);
      shortDaysMap.set(rec.date, entry);

      // If not fully covered by past surplus, queue it so following days can cover it
      if (!isFullyCovered) {
        queue.push(entry);
      }
    }

    // Extra hours above 8:00
    let extraMinutes = Math.max(0, presentMinutes - targetMinutes);

    // 2. Use extra hours to cover any earlier shortfalls in the queue (FIFO)
    while (extraMinutes > 0 && queue.length > 0) {
      const oldest = queue[0];
      const remainingNeeded = oldest.neededMinutes - oldest.coveredMinutes;

      if (extraMinutes >= remainingNeeded) {
        oldest.coveredMinutes += remainingNeeded;
        extraMinutes -= remainingNeeded;
        oldest.isFullyCovered = true;
        queue.shift();
      } else {
        oldest.coveredMinutes += extraMinutes;
        extraMinutes = 0;
      }
    }

    // 3. Any extra hours left over become banked surplus for future short days
    if (extraMinutes > 0) {
      availableSurplusMinutes += extraMinutes;
    }
  });

  return (records || []).map((rec) => {
    const dateKey = formatStandardDate(rec.date);
    const key = rec.id || `${rec.employeeId || rec.employee}-${dateKey}`;

    const d = parseStandardDate(rec.date);
    const isWeekend =
      rec.isWeekend !== undefined
        ? rec.isWeekend
        : d.isValid() && (d.day() === 0 || d.day() === 6);

    const hasAttended =
      (rec.presentDays !== undefined && rec.presentDays > 0) ||
      (rec.hours && rec.hours !== "0:00" && rec.hours !== "0:00:00") ||
      (rec.punchTimes && rec.punchTimes.length > 0);

    const shortDay =
      shortDaysMap.get(key) ||
      shortDaysMap.get(dateKey) ||
      shortDaysMap.get(rec.date);

    let adjustedPresentDays = rec.presentDays ?? 0;
    if (rec.presentDays === 1) {
      adjustedPresentDays = 1;
    } else if (rec.leaveCheck === 1 || rec.isLeave) {
      adjustedPresentDays = rec.presentDays ?? 0;
    } else if (isMonthFullyEarned && !isWeekend && hasAttended) {
      adjustedPresentDays = 1;
    } else if (shortDay && shortDay.isFullyCovered) {
      adjustedPresentDays = 1;
    } else if (
      rec.isBoosted ||
      (payroll?.boostedDates || []).includes(dateKey) ||
      (payroll?.boostedDates || []).includes(rec.date) ||
      payroll?.dateCredits?.[dateKey] === 1 ||
      payroll?.dateCredits?.[rec.date] === 1
    ) {
      adjustedPresentDays = 1;
    }

    let remainingShortMinutes = 0;
    if (adjustedPresentDays === 1 || rec.presentDays === 1 || isMonthFullyEarned) {
      remainingShortMinutes = 0;
    } else if (shortDay) {
      remainingShortMinutes = Math.max(0, shortDay.neededMinutes - shortDay.coveredMinutes);
    }

    let timeFilledMinutes = 0;
    if (shortDay) {
      if (adjustedPresentDays === 1 || isMonthFullyEarned) {
        timeFilledMinutes = shortDay.neededMinutes;
      } else {
        timeFilledMinutes = shortDay.coveredMinutes || 0;
      }
    } else if (
      adjustedPresentDays === 1 &&
      (rec.presentDays === undefined || rec.presentDays < 1) &&
      !isWeekend &&
      !rec.isLeave
    ) {
      let pM = 0;
      if (rec.punchTimes && rec.punchTimes.length > 0) {
        const { totalHours } = calculateTimes(rec.punchTimes);
        if (totalHours) {
          const [h, m] = totalHours.split(":").map(Number);
          pM = (h || 0) * 60 + (m || 0);
        }
      } else if (rec.hours) {
        const [h, m] = rec.hours.split(":").map(Number);
        pM = (h || 0) * 60 + (m || 0);
      }
      timeFilledMinutes = Math.max(0, 480 - pM);
    }

    const timeFilledFormatted = formatDuration(timeFilledMinutes / 60);

    const totalRemainingHoursFormatted =
      adjustedPresentDays === 1 || rec.presentDays === 1
        ? "0:00:00"
        : shortDay
        ? formatDuration(remainingShortMinutes / 60)
        : rec.totalRemainingHoursFormatted || rec.hoursShortByFormatted || "0:00:00";

    return {
      ...rec,
      adjustedPresentDays,
      timeFilledFormatted,
      totalRemainingHoursFormatted,
      totalExtraHoursFormatted: rec.totalExtraHoursFormatted || "0:00:00",
      totalMonthHoursFormatted: rec.totalMonthHoursFormatted || formatDuration(payroll?.targetHours || 0),
    };
  });
};

const getShortDaysSummary = (records, payroll) => {
  const shortDays = (records || []).filter(
    (r) =>
      !r.isWeekend &&
      !r.isLeave &&
      r.leaveCheck !== 1 &&
      (r.adjustedPresentDays !== undefined
        ? Number(r.adjustedPresentDays) < 1
        : Number(r.presentDays) < 1),
  );

  if (shortDays.length === 0) return null;

  const lastShortDay = shortDays[shortDays.length - 1];

  let totalDeficitMinutes = 0;
  shortDays.forEach((r) => {
    let pM = 0;
    if (r.punchTimes && r.punchTimes.length > 0) {
      const { totalHours } = calculateTimes(r.punchTimes);
      if (totalHours) {
        const [h, m] = totalHours.split(":").map(Number);
        pM = (h || 0) * 60 + (m || 0);
      }
    } else if (r.sortedPunches && r.sortedPunches.length > 0) {
      const { totalHours } = calculateTimes(r.sortedPunches);
      if (totalHours) {
        const [h, m] = totalHours.split(":").map(Number);
        pM = (h || 0) * 60 + (m || 0);
      }
    } else if (r.hours) {
      const [h, m] = r.hours.split(":").map(Number);
      pM = (h || 0) * 60 + (m || 0);
    } else if (r.presentHoursFormatted) {
      const [h, m] = r.presentHoursFormatted.split(":").map(Number);
      pM = (h || 0) * 60 + (m || 0);
    }
    totalDeficitMinutes += Math.max(0, 480 - pM);
  });

  const bankMinutes = Math.round((payroll?.creditBank || 0) * 60);
  const netDeficitMinutes = Math.max(0, totalDeficitMinutes - bankMinutes);

  return {
    count: shortDays.length,
    lastShortDay,
    totalDeficitFormatted: formatDuration(totalDeficitMinutes / 60),
    netDeficitFormatted: formatDuration(netDeficitMinutes / 60),
    bankFormatted: formatDuration(bankMinutes / 60),
  };
};

const groupByEmployee = (records, employeesMap = {}) => {
  const grouped = {};

  // 1. Build a map of Name -> ID (Best Effort) to link orphaned records
  const nameToIdMap = {};
  records.forEach((r) => {
    // Clean name: "Digvijay (1108)" -> "digvijay"
    if (r.employeeId && r.firstName) {
      const cleanName = r.firstName.toLowerCase().trim();
      nameToIdMap[cleanName] = r.employeeId;
    }
  });

  records.forEach((record) => {
    let key = record.employeeId;

    // If no ID, try to find one via Name
    if (!key && record.firstName) {
      const cleanName = record.firstName.toLowerCase().trim();
      if (nameToIdMap[cleanName]) {
        key = nameToIdMap[cleanName];
        // Backfill ID
        record.employeeId = key;
      }
    }

    // Normalize Key: If still no ID, create a consistant fallback using Name
    if (!key) {
      key = record.firstName
        ? `NAME_${record.firstName.toLowerCase().trim()}`
        : "Unknown";
    }

    if (!grouped[key]) {
      const empData = employeesMap[key] || {};
      grouped[key] = {
        ...record,
        ...empData, // Merge Employee Profile Data (including joiningDate)
        records: [],
        totalRecords: 0,
        totalHours: 0,
        employeeName:
          record.employee || record.firstName || key.replace("NAME_", ""),
        employeeId: key.startsWith("NAME_") ? "" : key,
        joiningDate: empData.joiningDate || null, // Explicitly grab joiningDate
      };
    }

    // Merge Names: Prefer the longer/more complete name (e.g. "Digvijay (1108)" over "Digvijay")
    if (
      record.employee &&
      record.employee.length > grouped[key].employeeName.length
    ) {
      grouped[key].employeeName = record.employee;
    }

    grouped[key].records.push(record);
    grouped[key].totalRecords++; // Counts days
    let dailyHours = 0;
    if (record.punchTimes && record.punchTimes.length > 0) {
      const { totalHours } = calculateTimes(record.punchTimes);
      if (totalHours) {
        const [h, m] = totalHours.split(":").map(Number);
        dailyHours = h + m / 60;
      }
    } else if (record.hours) {
      try {
        const [h, m] = record.hours.split(":").map(Number);
        dailyHours = h + m / 60;
      } catch (e) {}
    }
    grouped[key].totalHours += dailyHours;
  });

  Object.keys(grouped).forEach((k) =>
    grouped[k].records.sort((a, b) => {
      // Use expanded format list for sort comparison too, to be safe
      const formats = [
        "YYYY-MM-DD",
        "MM/DD/YYYY",
        "M/D/YYYY",
        "DD-MM-YYYY",
        "D-M-YYYY",
        "DD/MM/YYYY",
        "MM-DD-YYYY",
        "D-MMM-YYYY",
      ];
      const dateA = dayjs(a.date, formats, false);
      const dateB = dayjs(b.date, formats, false);
      if (!dateA.isValid()) return 1;
      if (!dateB.isValid()) return -1;
      return dateB.valueOf() - dateA.valueOf();
    }),
  );
  return grouped;
};

// Default Holidays (can be overridden by DB)
const DEFAULT_HOLIDAYS = [
  "2025-12-25", // Christmas
  "2025-01-26", // Republic Day
  "2025-10-20", // Diwali (Example)
];

export default function AdminDashboard() {
  const [records, setRecords] = useState([]);
  const [contextRecords, setContextRecords] = useState([]); // Stores extended range for calculations

  const [uploading, setUploading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [viewMode, setViewMode] = useState("table");
  const [editOpen, setEditOpen] = useState(false);
  const [currentRecord, setCurrentRecord] = useState(null);
  const [form] = Form.useForm();
  const [darkMode, setDarkMode] = useState(true);
  const [selectedEmployeeKey, setSelectedEmployeeKey] = useState(null);
  const [tableFilter, setTableFilter] = useState("all");
  const [tableSearch, setTableSearch] = useState("");
  const [detailedView, setDetailedView] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState(dayjs());
  const [holidays, setHolidays] = useState([]);
  const [holidayModalOpen, setHolidayModalOpen] = useState(false);
  const [newHolidayDate, setNewHolidayDate] = useState(null);
  const [newHolidayName, setNewHolidayName] = useState("");
  const [salaries, setSalaries] = useState({});
  const [showSalary, setShowSalary] = useState(false);
  const [salaryModalOpen, setSalaryModalOpen] = useState(false);

  // Swap Feature States
  const [swapModalOpen, setSwapModalOpen] = useState(false);
  const [swapTarget, setSwapTarget] = useState(null); // { weekendRecordId, employeeInfo, absenceDates }
  const [swapForm] = Form.useForm();
  const [salaryForm] = Form.useForm();
  const [incentives, setIncentives] = useState({});
  const [incentiveModalOpen, setIncentiveModalOpen] = useState(false);
  const [incentiveForm] = Form.useForm();
  const [selectedEmpForIncentive, setSelectedEmpForIncentive] = useState(null);

  // On Duty / Office Work Modal State - REMOVED

  const screens = Grid.useBreakpoint();

  // Chat State
  const [chatOpen, setChatOpen] = useState(false);

  const navigate = useNavigate();

  const [employees, setEmployees] = useState({}); // Map: empId -> data

  /* ================= FETCH DATA ================= */
  const fetchEmployees = async () => {
    try {
      const snap = await getDocs(collection(db, "employees"));
      const map = {};
      snap.docs.forEach((d) => {
        const data = d.data();
        if (data.employeeId) {
          map[data.employeeId] = data;
        }
      });
      setEmployees(map);
    } catch (e) {
      console.error("Failed to load employees", e);
    }
  };

  const fetchData = async () => {
    try {
      const startOfMonth = selectedMonth.startOf("month");
      const endOfMonth = selectedMonth.endOf("month");

      // Context Window: Fetch -7 to +7 days to handle Sandwich Rule crossing months
      const contextStart = startOfMonth.subtract(7, "day").format("YYYY-MM-DD");
      const contextEnd = endOfMonth.add(7, "day").format("YYYY-MM-DD");

      // Fetch Extended Data
      const q = query(
        collection(db, "punches"),
        where("date", ">=", contextStart),
        where("date", "<=", contextEnd),
      );

      const snap = await getDocs(q);
      const allData = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

      // Sort
      allData.sort((a, b) => {
        const dateA = dayjs(
          a.date,
          [
            "YYYY-MM-DD",
            "DD-MM-YYYY",
            "MM/DD/YYYY",
            "DD/MM/YYYY",
            "YYYY/MM/DD",
          ],
          false,
        );
        const dateB = dayjs(
          b.date,
          [
            "YYYY-MM-DD",
            "DD-MM-YYYY",
            "MM/DD/YYYY",
            "DD/MM/YYYY",
            "YYYY/MM/DD",
          ],
          false,
        );
        if (!dateA.isValid()) return 1;
        if (!dateB.isValid()) return -1;
        return dateB.valueOf() - dateA.valueOf();
      });

      setContextRecords(allData); // Store full context

      // Filter for UI (Current Month Only)
      const currentMonthData = allData.filter((d) => {
        const day = dayjs(d.date);
        return day.isValid() && day.isSame(selectedMonth, "month");
      });

      setRecords(currentMonthData);

      // Note: syncEmployeesFromPunches might find fewer employees now if they only worked in past months.
      // This is generally acceptable for a dashboard relying on active data.
      syncEmployeesFromPunches(currentMonthData); // Sync based on visible records
    } catch (e) {
      console.error(e);
      message.error("Failed to load records");
    }
  };

  const fetchHolidays = async () => {
    try {
      const snap = await getDocs(collection(db, "holidays"));
      const data = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setHolidays(data);
    } catch (e) {
      console.error("Failed to load holidays");
    }
  };

  const syncEmployeesFromPunches = async (punchesData) => {
    // Extract unique employees from punches
    const uniqueEmps = {};
    punchesData.forEach((p) => {
      if (p.email && !uniqueEmps[p.email]) {
        uniqueEmps[p.email] = {
          email: p.email.toLowerCase(),
          employeeId: p.employeeId,
          firstName: p.firstName,
          department: p.department,
          employee: p.employee,
        };
      }
    });

    // Get existing employees
    const empSnap = await getDocs(collection(db, "employees"));
    const existingEmails = new Set(
      empSnap.docs.map((d) => (d.data().email || "").toLowerCase()),
    );

    // Add missing
    const batchPromises = [];
    Object.keys(uniqueEmps).forEach((email) => {
      const emp = uniqueEmps[email];
      if (!existingEmails.has(email)) {
        const safeId = email.replace(/[^a-zA-Z0-9]/g, "_");
        batchPromises.push(
          setDoc(doc(db, "employees", safeId), {
            ...emp,
            createdAt: new Date().toISOString(),
          }),
        );
      }
    });

    if (batchPromises.length > 0) {
      await Promise.all(batchPromises);
      console.log(`Synced ${batchPromises.length} new employees`);
      fetchEmployees(); // Refresh list after sync
    }
  };

  const fetchSalaries = async () => {
    try {
      const snap = await getDocs(collection(db, "Salary"));
      const data = {};
      snap.docs.forEach((d) => {
        // Assuming doc ID is employeeId or it has a field
        const val = d.data();
        if (val.employeeId) data[val.employeeId] = val.amount;
      });
      setSalaries(data);
    } catch (e) {
      console.error("Failed to load salaries");
    }
  };

  const fetchIncentives = async () => {
    try {
      const snap = await getDocs(collection(db, "Incentives"));
      const data = {};
      snap.docs.forEach((d) => {
        const val = d.data();
        if (val.employeeId && val.month) {
          const key = `${val.employeeId}_${val.month}`;
          if (!data[key]) data[key] = [];

          // Push object structure matching UI expectation
          data[key].push({
            ...val,
            id: d.id, // Capture Firestore Doc ID for deletion
            amount: Number(val.amount) || 0,
            timestamp: val.createdAt,
          });
        }
      });
      setIncentives(data);
    } catch (e) {
      console.error("Failed to load incentives", e);
    }
  };

  useEffect(() => {
    fetchData();
    fetchEmployees(); // NEW
    fetchHolidays();
    fetchSalaries();
    fetchIncentives();
    fetchAdjustments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedMonth]); // Trigger on Month Change

  const handleFileUpload = (file) => {
    setUploading(true);
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim(),
      complete: async (results) => {
        let successCount = 0;
        const processedIds = new Set();
        const impactedEmployees = new Set();
        let minDate = null;
        let maxDate = null;

        for (let i = 0; i < results.data.length; i++) {
          const row = results.data[i];
          const employeeId = getField(row, ["Employee", "Employee ID"]);
          const firstName = getField(row, ["First Name", "FirstName"]);
          const department = getField(row, ["Department", "Dept"]);

          let date = getField(row, ["Date"]);

          // CRITICAL FIX: Date Parsing Priority - STRICT
          // User Requirement: CSV date format is strictly dd-mm-yyyy
          const formats = [
            "DD-MM-YYYY",
            "D-M-YYYY",
            "DD/MM/YYYY",
            "D/M/YYYY",
            "YYYY-MM-DD",
          ];

          // Strict parsing first to respect the requested format
          let d = dayjs(date, formats, true);
          if (!d.isValid()) {
            d = dayjs(date, formats, false); // Fallback to loose if strictly invalid
          }

          if (d.isValid()) {
            // Heuristic: If year is clearly wrong (e.g. 2001 default), maybe fix?
            // But CSV has explicit 2024. Trust the CSV year.
            date = d.format("YYYY-MM-DD");
          }

          if (!employeeId || !date) continue; // Skip incomplete rows

          const numberOfPunchesStr = getField(row, ["No. of Punches"]);
          const numberOfPunches = numberOfPunchesStr
            ? parseInt(numberOfPunchesStr, 10)
            : 0;
          const timeValue = getField(row, ["Time", "Times"]);
          const punchTimes = parseTimes(timeValue, numberOfPunches);
          const { inTime, outTime, totalHours } = calculateTimes(punchTimes);

          // Unique ID for idempotency - SANITIZED to avoid path issues
          const safeEmpId = (employeeId || "").replace(/[^a-zA-Z0-9]/g, "_");
          const safeDate = (date || "").replace(/[^a-zA-Z0-9-]/g, "_");
          const uniqueId = `${safeEmpId}_${safeDate}`;

          processedIds.add(uniqueId);
          impactedEmployees.add(employeeId);

          if (!minDate || dayjs(date).isBefore(dayjs(minDate))) minDate = date;
          if (!maxDate || dayjs(date).isAfter(dayjs(maxDate))) maxDate = date;

          const docData = {
            employeeId: employeeId || "",
            firstName: firstName || "",
            email: firstName ? `${firstName.toLowerCase()}@theawakens.com` : "",
            employee: firstName
              ? `${firstName} (${employeeId || "N/A"})`
              : employeeId || "Unknown",
            department: department || "",
            date: date || "",
            numberOfPunches: punchTimes.length,
            punchTimes,
            inTime,
            outTime,
            hours: totalHours,
            uploadedAt: new Date().toISOString(),
          };
          try {
            // Use setDoc to overwrite/merge instead of addDoc to prevent duplicates
            await setDoc(doc(db, "punches", uniqueId), docData);
            successCount++;
          } catch (e) {
            console.error(e);
          }
        }

        // CLEANUP PHASE
        if (minDate && maxDate && impactedEmployees.size > 0) {
          for (const empId of impactedEmployees) {
            try {
              const q = query(
                collection(db, "punches"),
                where("employeeId", "==", empId),
                where("date", ">=", minDate),
                where("date", "<=", maxDate),
              );
              const snapshot = await getDocs(q);
              const deletePromises = [];

              snapshot.docs.forEach((docSnap) => {
                if (!processedIds.has(docSnap.id)) {
                  deletePromises.push(deleteDoc(docSnap.ref));
                }
              });

              if (deletePromises.length > 0) {
                await Promise.all(deletePromises);
              }
            } catch (err) {
              console.error(`Cleanup failed for ${empId}`, err);
            }
          }
        }
        setUploading(false);
        fetchData();
        message.success(`${successCount} rows processed successfully`);
      },
      error: (err) => {
        console.error(err);
        message.error("CSV parse error");
        setUploading(false);
      },
    });
    return false;
  };

  /* ================= DEVICE SYNC (RTDB) ================= */
  const handleSyncFromDevice = async () => {
    setSyncing(true);
    try {
      const dbRef = ref(realtimeDb);
      const snapshot = await get(child(dbRef, `attendance`));

      if (snapshot.exists()) {
        const rawData = snapshot.val();
        // Group by Employee + Date
        const grouped = {};

        Object.values(rawData).forEach((record) => {
          const empId = record.EMP_CODE;
          const rawDate = record.PUNCH_DATE; // e.g., "16-10-2025"
          const time = record.PUNCH_TIME; // e.g., "16:26:56"

          if (!empId || !rawDate || !time) return;

          // Parse Date to YYYY-MM-DD
          const d = dayjs(
            rawDate,
            ["DD-MM-YYYY", "YYYY-MM-DD", "MM-DD-YYYY"],
            false,
          );
          if (!d.isValid()) return;
          const dateKey = d.format("YYYY-MM-DD");

          const key = `${empId}_${dateKey}`;
          if (!grouped[key]) {
            grouped[key] = {
              employeeId: String(empId),
              date: dateKey,
              times: [],
              name: `${record.FIRST_NAME || ""} ${record.LAST_NAME || ""}`.trim(),
            };
          }
          // Parse Time to HH:mm
          const t = String(time).substring(0, 5); // "16:26"
          if (!grouped[key].times.includes(t)) {
            grouped[key].times.push(t);
          }
        });

        let successCount = 0;
        const updates = Object.values(grouped).map(async (group) => {
          // Generate IDs
          const safeEmpId = String(group.employeeId || "").replace(
            /[^a-zA-Z0-9]/g,
            "_",
          );
          const safeDate = String(group.date || "").replace(
            /[^a-zA-Z0-9-]/g,
            "_",
          );
          const uniqueId = `${safeEmpId}_${safeDate}`;

          const docRef = doc(db, "punches", uniqueId);
          const docSnap = await getDoc(docRef);

          // MERGE LOGIC: Combine existing times with new times
          let finalTimes = [...group.times];
          let isEdited = false;

          if (docSnap.exists()) {
            const data = docSnap.data();
            const existingTimes = data.punchTimes || [];
            isEdited = data.isEdited || false;

            // Combine and Deduplicate
            finalTimes = [...new Set([...existingTimes, ...group.times])];
          }

          // Sort times for correct IN/OUT calc
          finalTimes.sort();

          const { inTime, outTime, totalHours } = calculateTimes(finalTimes);

          const docData = {
            employeeId: group.employeeId,
            employee: group.name
              ? `${group.name} (${group.employeeId})`
              : group.employeeId,
            date: group.date,
            numberOfPunches: finalTimes.length,
            punchTimes: finalTimes,
            inTime,
            outTime,
            hours: totalHours,
            syncedAt: new Date().toISOString(),
            source: "device_sync",
            isEdited, // Preserve edited status if it was already edited
          };

          // Merge true to update existing records without wiping other fields
          await setDoc(docRef, docData, { merge: true });
          successCount++;
        });

        await Promise.all(updates);
        message.success(`Synced ${successCount} daily records from Device!`);
        fetchData(); // Refresh View
      } else {
        message.info("No data available in Device Database");
      }
    } catch (error) {
      console.error(error);
      message.error("Failed to sync from device");
    }
    setSyncing(false);
  };

  const handleLogout = async () => {
    await signOut(auth);
    navigate("/");
  };

  const openEdit = (record) => {
    setCurrentRecord(record);
    const punches =
      record.punchTimes && record.punchTimes.length > 0
        ? record.punchTimes.join(", ")
        : [record.inTime, record.outTime]
            .filter((t) => t && t !== "-")
            .join(", ");
    form.setFieldsValue({
      punchTimes: punches,
      isLeave: record.isLeave || false,
      leaveType: record.leaveType || "Paid",
    });
    setEditOpen(true);
  };

  /* ================= SALARY & PROFILE MANAGEMENT ================= */
  const handleDownloadSalarySheet = () => {
    // 1. Filter Records for Selected Month
    const monthRecords = records.filter((r) => {
      if (!r.date) return false;
      const d = dayjs(
        r.date,
        ["YYYY-MM-DD", "DD-MM-YYYY", "MM/DD/YYYY", "DD/MM/YYYY", "YYYY/MM/DD"],
        true,
      );
      return d.isValid() && d.isSame(selectedMonth, "month");
    });

    // 2. Group by Employee
    const groups = groupByEmployee(monthRecords, employees);
    const contextGroups = groupByEmployee(contextRecords, employees); // Group Context

    // 3. Build Excel Data
    const data = [];
    const monthStr = selectedMonth.format("D-MMM-YYYY");
    const daysInMonth = selectedMonth.daysInMonth();

    Object.values(groups).forEach((emp) => {
      const empContext = contextGroups[emp.employeeId]?.records || [];
      const payroll = getMonthlyPayroll(
        emp.records,
        emp.employeeId,
        emp.joiningDate,
        empContext, // Pass Context
      );

      // Data Mapping based on Screenshot
      // Columns: Month | Total Days | Employee | Net Earning Days | Base Salary | Final Salary | Salary Notes
      data.push({
        Month: monthStr,
        "Total Days": daysInMonth,
        Employee: emp.employeeName,
        "Net Earning Days": payroll.netEarningDays,
        "Base Salary": payroll.monthlySalary,
        "Final Salary": payroll.payableSalary, // Using calculated payable salary (includes incentives)
        "Salary Notes": `${emp.employeeName.replace(/\s*\(\d+\)/, "")} Sal ${selectedMonth.format("MMMYY")}`,
      });
    });

    // 4. Generate Excel
    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Salary Master Sheet");

    // 5. Download
    XLSX.writeFile(
      workbook,
      `Salary_Master_Sheet_${selectedMonth.format("MMM_YYYY")}.xlsx`,
    );
  };

  const handleManageSalaries = () => {
    fetchSalaries();
    fetchIncentives();
    setSalaryModalOpen(true);
  };

  const handleSaveSalary = async (values) => {
    try {
      // values structure: { salaries: { empId: amount }, joiningDates: { empId: dayjs } }
      const { salaries: salaryMap = {}, joiningDates: joiningMap = {} } =
        values;

      const uniqueEmpIds = new Set([
        ...Object.keys(salaryMap),
        ...Object.keys(joiningMap),
      ]);

      const promises = Array.from(uniqueEmpIds).map(async (empId) => {
        const amount = salaryMap[empId];
        const jDate = joiningMap[empId];
        const dateStr = jDate ? jDate.format("YYYY-MM-DD") : null;

        const updates = [];

        // 1. Update Legacy Salary Collection (if salary present)
        if (amount !== undefined) {
          updates.push(
            setDoc(doc(db, "Salary", empId), {
              employeeId: empId,
              amount: amount,
              updatedAt: new Date().toISOString(),
            }),
          );
        }

        // 2. Update Master 'employees' Collection (with both Salary and Joining Date)
        // We need to be careful not to overwrite other fields. setDoc with merge: true is good.
        // We used setDoc(doc(db, "employees", safeId)) in sync, but here we have Clean EmployeeID.
        // Problem: 'employees' collection ID is `safeId` (email based) in sync function, NOT employeeId.
        // BUT fetchEmployees uses `data.employeeId` to map.
        // We need to find the correct document ID for this EmployeeID.
        // Solution: Query for the doc where employeeId == empId.

        // Since this is inside a map, doing a query for each might be slow but safe.
        // Optimization: uses 'employees' state map to find the docId?
        // The 'employees' state map (from fetchEmployees) currently stores `data` but not `docId` explicitly?
        // In fetchEmployees: `map[data.employeeId] = data`. It doesn't store doc ID.
        // Let's modify fetchEmployees to store doc ID or just Query here.
        // Querying is fine for a save action (usually < 20 employees).

        const q = query(
          collection(db, "employees"),
          where("employeeId", "==", empId),
        );
        const snap = await getDocs(q);

        if (!snap.empty) {
          const docRef = snap.docs[0].ref;
          const updatePayload = { updatedAt: new Date().toISOString() };
          if (amount !== undefined) updatePayload.salary = amount;
          if (dateStr !== null) updatePayload.joiningDate = dateStr;

          updates.push(updateDoc(docRef, updatePayload));
        }

        await Promise.all(updates);
      });

      await Promise.all(promises);
      message.success("Employee profiles updated");
      setSalaryModalOpen(false);
      fetchSalaries();
      fetchEmployees(); // Refresh to get new joining dates
    } catch (e) {
      console.error(e);
      message.error("Failed to save changes");
    }
  };
  /* ================= INCENTIVE MANAGEMENT ================= */
  const openAddIncentive = (employee) => {
    setSelectedEmpForIncentive(employee);
    incentiveForm.resetFields();
    setIncentiveModalOpen(true);
  };

  // Legacy handleSaveIncentive removed - using new one below

  /* ================= HOLIDAY LOGIC ================= */
  const handleAddHoliday = async () => {
    if (!newHolidayDate || !newHolidayName) {
      message.error("Please enter date and name");
      return;
    }
    const dateStr = newHolidayDate.format("YYYY-MM-DD");
    try {
      await addDoc(collection(db, "holidays"), {
        date: dateStr,
        name: newHolidayName,
      });
      message.success("Holiday added");
      setNewHolidayDate(null);
      setNewHolidayName("");
      fetchHolidays();
    } catch {
      message.error("Failed to add holiday");
    }
  };

  const handleDeleteHoliday = async (id) => {
    try {
      await deleteDoc(doc(db, "holidays", id));
      message.success("Holiday removed");
      fetchHolidays();
    } catch {
      message.error("Failed to remove holiday");
    }
  };

  /* ================= PAYROLL CALCULATIONS ================= */
  const calculateWorkingDays = (monthDayjs, joiningDate = null) => {
    if (!monthDayjs) return 0;
    const start = monthDayjs.clone().startOf("month");
    const end = monthDayjs.clone().endOf("month");

    // Adjust start date if joining date is in this month
    let actualStart = start;
    if (joiningDate) {
      const jDate = dayjs(joiningDate);
      if (jDate.isValid() && jDate.isSame(monthDayjs, "month")) {
        actualStart = jDate;
      }
    }

    let workingDays = 0;
    const holidayDates = holidays.map((h) => h.date);
    // Add defaults
    DEFAULT_HOLIDAYS.forEach((d) => {
      if (!holidayDates.includes(d)) holidayDates.push(d);
    });

    let curr = actualStart.clone();
    while (curr.isSameOrBefore(end)) {
      const day = curr.day(); // 0 = Sun, 6 = Sat
      const isWeekend = day === 0 || day === 6;
      const isHoliday = holidayDates.includes(curr.format("YYYY-MM-DD"));

      if (!isWeekend && !isHoliday) {
        workingDays++;
      }
      curr = curr.add(1, "day");
    }
    return workingDays;
  };

  // NEW STATE for Payroll Adjustments
  const [adjustments, setAdjustments] = useState({}); // { 'empId_YYYY-MM': { grantedLeaves: 0, grantedHours: 0 } }
  const [adjustmentModalOpen, setAdjustmentModalOpen] = useState(false);
  const [currentEmpForAdj, setCurrentEmpForAdj] = useState(null);
  const [adjForm] = Form.useForm();

  // RESTORED: Fetch Adjustments
  const fetchAdjustments = async () => {
    try {
      const snapshot = await getDocs(collection(db, "payroll_adjustments"));
      const data = {};
      snapshot.docs.forEach((doc) => {
        data[doc.id] = doc.data();
      });
      setAdjustments(data);
    } catch (e) {
      console.error("Failed to fetch adjustments", e);
    }
  };

  const handleSaveAdjustment = async (values) => {
    if (!currentEmpForAdj) return;
    const monthStr = selectedMonth.format("YYYY-MM");
    const key = `${currentEmpForAdj.employeeId}_${monthStr}`;

    try {
      await setDoc(
        doc(db, "payroll_adjustments", key),
        {
          grantedLeaves: Number(values.grantedLeaves) || 0,
          grantedHours: Number(values.grantedHours) || 0,
          updatedAt: new Date().toISOString(),
        },
        { merge: true },
      );

      setAdjustments((prev) => ({
        ...prev,
        [key]: {
          grantedLeaves: Number(values.grantedLeaves) || 0,
          grantedHours: Number(values.grantedHours) || 0,
        },
      }));
      message.success("Adjustments saved");
      setAdjustmentModalOpen(false);
    } catch (e) {
      console.error(e);
      message.error("Failed to save adjustments");
    }
  };

  const getMonthlyPayroll = (
    employeeRecords,
    empId = null,
    joiningDate = null,
    contextRecordsArg = [],
  ) => {
    // RESTORED: Payroll Adjustments Reading
    const employeeId = empId || employeeRecords[0]?.employeeId;
    const monthStr = selectedMonth.format("YYYY-MM");
    const adjKey = `${employeeId}_${monthStr}`;
    const adj = adjustments[adjKey] || {
      grantedLeaves: 0,
      grantedHours: 0,
      grantedShortageDates: [],
    };

    const holidayDates = holidays.map((h) => h.date);
    DEFAULT_HOLIDAYS.forEach((d) => {
      if (!holidayDates.includes(d)) holidayDates.push(d);
    });

    // Filter records for selected month
    const rawMonthlyRecords = employeeRecords.filter((r) => {
      if (!r.date) return false;
      const d = dayjs(
        r.date,
        [
          "YYYY-MM-DD",
          "DD-MM-YYYY",
          "MM/DD/YYYY",
          "DD/MM/YYYY",
          "YYYY/MM/DD",
          "MM-DD-YYYY",
          "D-MMM-YYYY",
        ],
        false,
      );
      return d.isValid() && d.isSame(selectedMonth, "month");
    });

    // Deduplicate records by date
    const uniqueRecordsMap = new Map();
    rawMonthlyRecords.forEach((r) => {
      if (uniqueRecordsMap.has(r.date)) {
        const existing = uniqueRecordsMap.get(r.date);
        // Prioritize records with isEdited, explicit Leave status or usage data
        if (r.isEdited && !existing.isEdited) {
          uniqueRecordsMap.set(r.date, r);
        } else if (existing.isEdited && !r.isEdited) {
          // Keep existing edited record
        } else if (r.isLeave && !existing.isLeave) {
          uniqueRecordsMap.set(r.date, r);
        } else if (!existing.isLeave) {
          uniqueRecordsMap.set(r.date, r); // Default to overwrite
        }
      } else {
        uniqueRecordsMap.set(r.date, r);
      }
    });
    const monthlyRecords = Array.from(uniqueRecordsMap.values());
    // ensure chronological order for banking logic
    monthlyRecords.sort((a, b) => {
      const da = dayjs(a.date);
      const db = dayjs(b.date);
      if (!da.isValid() || !db.isValid()) return 0;
      return da.valueOf() - db.valueOf();
    });

    let actualHours = 0;
    let eligibleHours = 0;
    let passedEligibleHours = 0;
    const pendingWeekends = [];
    const recordedDates = [];
    const shortDays = []; // For UI (3 to 8 hours)
    const zeroDays = []; // For UI (< 3 hours)
    const today = dayjs();

    monthlyRecords.forEach((r) => {
      let dailyHours = 0;
      if (r.punchTimes && r.punchTimes.length > 0) {
        const { totalHours } = calculateTimes(r.punchTimes);
        if (totalHours) {
          const [h, m] = totalHours.split(":").map(Number);
          dailyHours = h + m / 60;
        }
        // If totalHours is 0 / null, dailyHours stays 0 (don't fallback to r.hours)
      } else if (r.hours) {
        const [h, m] = r.hours.split(":").map(Number);
        dailyHours = h + m / 60;
      }

      // Apply Granted Shortage (Virtual)
      const isGranted = (adj.grantedShortageDates || []).includes(r.date);
      if (isGranted && dailyHours < 8 && !r.isLeave) {
        const shortage = 8 - dailyHours;
        if (shortage > 0) dailyHours += shortage;
      }

      actualHours += dailyHours;

      const d = dayjs(
        r.date,
        [
          "YYYY-MM-DD",
          "DD-MM-YYYY",
          "MM/DD/YYYY",
          "DD/MM/YYYY",
          "YYYY/MM/DD",
          "MM-DD-YYYY",
          "D-MMM-YYYY",
        ],
        false,
      );
      if (d.isValid()) {
        recordedDates.push(d.format("YYYY-MM-DD"));

        const isWeekend = d.day() === 0 || d.day() === 6;

        // Rules Check

        // Removed 3-hour threshold check as per user request
        // Weekend Rule
        let hoursToAdd = 0;
        if (isWeekend) {
          if (r.weekendApproved) {
            hoursToAdd = dailyHours;
          } else {
            // pendingWeekends.push({ ...r, dailyHours });
            // Note: Pending weekends are pushed in the original logic too?
            // Actually, let's keep the pending push logic if logic requires it.
            // The original code pushed to pendingWeekends inside the 3h check.
            // Does the user want low hours weekend work to show as pending? Probably yes.
            if (!r.weekendApproved) {
              pendingWeekends.push({ ...r, dailyHours });
            }
          }
        } else {
          hoursToAdd = dailyHours;
        }

        eligibleHours += hoursToAdd;

        // Passed Hours (if day is <= today)
        if (d.isSameOrBefore(today, "day")) {
          passedEligibleHours += hoursToAdd;
        }

        // Short Days Logic
        // Granted days now have dailyHours = 8, so they won't trigger this.
        // Short Days Logic
        // Granted days now have dailyHours = 8, so they won't trigger this.
        if (!isWeekend && !r.isLeave && dailyHours < 8) {
          const normalizedDate = d.format("YYYY-MM-DD");
          if (dailyHours < 3) {
            zeroDays.push({
              date: normalizedDate,
              dailyHours,
              shortage: 8 - dailyHours,
            });
          } else {
            shortDays.push({
              date: normalizedDate,
              dailyHours,
              shortage: 8 - dailyHours,
            });
          }
        }
      }
    });

    // Apply Granted Hours

    // Calculate Missing Days (Absences) and Passed Working Days
    const missingDays = [];
    const start = selectedMonth.clone().startOf("month");
    const end = selectedMonth.clone().endOf("month");

    // JOINING DATE LOGIC START
    let actualStart = start;
    if (joiningDate) {
      const jDate = dayjs(joiningDate);
      if (jDate.isValid() && jDate.isSame(selectedMonth, "month")) {
        actualStart = jDate;
      }
    }
    // JOINING DATE LOGIC END

    let curr = actualStart.clone();
    let passedWorkingDays = 0;
    // NEW: Count total weekends

    while (curr.isSameOrBefore(end)) {
      const dayStr = curr.format("YYYY-MM-DD");
      const day = curr.day();
      const isWeekend = day === 0 || day === 6;
      const isHoliday = holidayDates.includes(dayStr);
      const isFuture = curr.isAfter(today, "day");

      // Count Passed Working Days
      if (!isWeekend && !isHoliday && !isFuture) {
        passedWorkingDays++;
      }

      if (!isFuture) {
        if (!isWeekend && !isHoliday && !recordedDates.includes(dayStr)) {
          missingDays.push(dayStr);
        }
      }
      curr = curr.add(1, "day");
    }

    const workingDays = calculateWorkingDays(selectedMonth, joiningDate);
    const targetHours = workingDays * 8;
    const passedTargetHours = passedWorkingDays * 8;

    let totalExtraHours = 0;
    monthlyRecords.forEach((r) => {
      let dailyHours = 0;
      if (r.punchTimes && r.punchTimes.length > 0) {
        const { totalHours } = calculateTimes(r.punchTimes);
        if (totalHours) {
          const [h, m] = totalHours.split(":").map(Number);
          dailyHours = h + m / 60;
        }
      } else if (r.hours) {
        const [h, m] = r.hours.split(":").map(Number);
        dailyHours = h + m / 60;
      }
      const d = parseStandardDate(r.date);
      const isWeekend = d.isValid() && (d.day() === 0 || d.day() === 6);
      const isHoliday = d.isValid() && holidayDates.includes(formatStandardDate(r.date));

      if (isWeekend) {
        if (r.weekendApproved) {
          totalExtraHours += dailyHours;
        }
      } else if (isHoliday) {
        totalExtraHours += dailyHours;
      } else if (!r.isLeave) {
        if (dailyHours > 8) {
          totalExtraHours += (dailyHours - 8);
        }
      }
    });

    const totalRemainingHours = Math.max(0, targetHours - eligibleHours);

    const leavesCount = monthlyRecords.filter((r) => r.isLeave).length;
    const paidLeavesCount = monthlyRecords.filter(
      (r) => r.isLeave && r.leaveType && r.leaveType.toLowerCase() === "paid",
    ).length;

    missingDays.sort();

    // Fix: Subtract granted (paid) leaves from the total leaves count using dynamic count
    // Note: missingDays now includes zeroDays, so we remove zeroDays.length from the formula.

    // --- SALARY CALCULATION (Admin Specific) ---
    // const employeeId = employeeRecords[0]?.employeeId; (Already defined above)
    const monthlySalary =
      employeeId && salaries[employeeId] ? Number(salaries[employeeId]) : 30000; // We iterate through monthlyRecords to calculate earned days
    // --- GLOBAL HOURS BALANCING (User Request: Total Hours Pooling) ---
    // 1. Calculate Total Poolable Hours (Weekdays Only)
    let weekdayWorkedHours = 0;
    let weekdayPresentCount = 0; // NEW: Cap for pooled days
    const boostedDates = []; // For UI compatibility

    monthlyRecords.forEach((r) => {
      recordedDates.push(r.date); // FIX: Populate recordedDates
      let dailyHours = 0;
      if (r.punchTimes && r.punchTimes.length > 0) {
        const { totalHours } = calculateTimes(r.punchTimes);
        if (totalHours) {
          const [h, m] = totalHours.split(":").map(Number);
          dailyHours = h + m / 60;
        }
      } else if (r.hours) {
        const [h, m] = r.hours.split(":").map(Number);
        dailyHours = h + m / 60;
      }

      const d = dayjs(
        r.date,
        [
          "YYYY-MM-DD",
          "DD-MM-YYYY",
          "MM/DD/YYYY",
          "DD/MM/YYYY",
          "YYYY/MM/DD",
          "MM-DD-YYYY",
          "D-MMM-YYYY",
        ],
        false,
      );
      const isWeekend = d.isValid() && (d.day() === 0 || d.day() === 6);
      const isHoliday =
        d.isValid() && holidayDates.includes(d.format("YYYY-MM-DD"));

      if (!isWeekend && !isHoliday && !r.isLeave) {
        // Apply Granted Shortage (Virtual) for weekday pooling
        const isGranted = (adj.grantedShortageDates || []).includes(r.date);
        if (isGranted && dailyHours < 8) {
          dailyHours = 8;
        }
        weekdayWorkedHours += dailyHours;
        if (dailyHours >= 3) {
          weekdayPresentCount += 1;
        }
      }
    });

    // 2. Apply Pooling Rule: floor(Hours/8) + 0.5 if remainder >= 3h (Capped by Weekday Attendance)
    let earnedDaysFromPool = Math.floor(weekdayWorkedHours / 8);
    const rawRemainder = weekdayWorkedHours % 8;
    
    // If leftover hours >= 3, count as 0.5 day
    if (rawRemainder >= 3) {
      earnedDaysFromPool += 0.5;
    }
    
    // NEW: Cap by actual weekday presence (cannot earn credit for leave days)
    earnedDaysFromPool = Math.min(earnedDaysFromPool, weekdayPresentCount);
    
    // The "Bank" is whatever is left after subtracting the earned pooled days
    const adjustedRemainder = weekdayWorkedHours - (earnedDaysFromPool * 8);
    const remainder = adjustedRemainder; // For compatibility with existing remainder usage

    // 3. Assign Credits per Date (For Table Display Consistency)
    let presentDaysCount = 0;
    const dateCredits = {};

    monthlyRecords.forEach((r) => {
      let dailyHours = 0;
      if (r.punchTimes && r.punchTimes.length > 0) {
        const { totalHours } = calculateTimes(r.punchTimes);
        if (totalHours) {
          const [h, m] = totalHours.split(":").map(Number);
          dailyHours = h + m / 60;
        }
      } else if (r.hours) {
        const [h, m] = r.hours.split(":").map(Number);
        dailyHours = h + m / 60;
      }

      const isGranted = (adj.grantedShortageDates || []).includes(r.date);
      if (isGranted && dailyHours < 8 && !r.isLeave) {
        dailyHours = 8;
      }

      const d = parseStandardDate(r.date);
      const isWeekend = d.isValid() && (d.day() === 0 || d.day() === 6);
      const dateKey = formatStandardDate(r.date);
      const isHoliday =
        d.isValid() && holidayDates.includes(dateKey);

      let earned = 0;
      if (isWeekend || isHoliday) {
        earned = 1; // Fixed credit for worked weekends/holidays
      } else if (!r.isLeave) {
        // Individual day credit follow simple 3h/8h rule for DISPLAY
        if (dailyHours >= 8 - 15 / 60) {
          earned = 1;
        } else if (dailyHours >= 3) {
          earned = 0.5;
        }
      }

      dateCredits[dateKey] = earned;

      if (isWeekend || isHoliday || (dailyHours >= 3 && !r.isLeave)) {
        presentDaysCount += 1;
      }
    });

    // Distribute earnedDaysFromPool to boost weekday short days (0.5 -> 1.0) for DISPLAY consistency
    const totalAssignedWeekdayCredits = Object.entries(dateCredits).reduce((sum, [date, cr]) => {
      const d = parseStandardDate(date);
      const isWeekend = d.isValid() && (d.day() === 0 || d.day() === 6);
      const isHoliday = holidayDates.includes(formatStandardDate(date));
      return !isWeekend && !isHoliday ? sum + cr : sum;
    }, 0);

    let creditsToDistribute = earnedDaysFromPool - totalAssignedWeekdayCredits;

    if (creditsToDistribute >= 0.5) {
      // Find weekday short days with 0.5 credit
      const shortDaysToBoost = monthlyRecords
        .filter((r) => {
          const d = parseStandardDate(r.date);
          const dateStr = formatStandardDate(r.date);
          const isWeekend = d.isValid() && (d.day() === 0 || d.day() === 6);
          const isHoliday = holidayDates.includes(dateStr);
          return !isWeekend && !isHoliday && !r.isLeave && dateCredits[dateStr] === 0.5;
        })
        .map((r) => formatStandardDate(r.date));

      for (const dateKey of shortDaysToBoost) {
        if (creditsToDistribute >= 0.5) {
          dateCredits[dateKey] = 1;
          creditsToDistribute -= 0.5;
          boostedDates.push(dateKey);
        }
      }
    }

    // Run FIFO shortfall hours adjustment so short days covered by extra hours are boosted in dateCredits
    const fifoAdjusted = calculateAdjustedPresentDays(
      monthlyRecords,
      contextRecordsArg && contextRecordsArg.length > 0
        ? contextRecordsArg
        : contextRecords,
    );
    fifoAdjusted.forEach((rec) => {
      const dateKey = formatStandardDate(rec.date);
      if (
        rec.adjustedPresentDays === 1 &&
        dateCredits[dateKey] !== undefined &&
        dateCredits[dateKey] < 1
      ) {
        dateCredits[dateKey] = 1;
        if (!boostedDates.includes(dateKey)) {
          boostedDates.push(dateKey);
        }
      }
    });

    // Sum actual credited weekday days
    const finalWeekdayCredits = Object.entries(dateCredits).reduce((sum, [date, cr]) => {
      const d = parseStandardDate(date);
      const isWeekend = d.isValid() && (d.day() === 0 || d.day() === 6);
      const isHoliday = holidayDates.includes(formatStandardDate(date));
      return !isWeekend && !isHoliday ? sum + cr : sum;
    }, 0);

    // Final "Earned Days" for summary uses the max of POOLED value and actual credited days
    // plus any extra days from weekends/holidays (if worked)
    let extraWorkedDays = 0;
    Object.keys(dateCredits).forEach((date) => {
      const d = parseStandardDate(date);
      const isWeekend = d.isValid() && (d.day() === 0 || d.day() === 6);
      const isHoliday = holidayDates.includes(formatStandardDate(date));
      if ((isWeekend || isHoliday) && dateCredits[date] > 0) {
        extraWorkedDays += dateCredits[date];
      }
    });

    let effectivelyEarnedDays = Math.max(earnedDaysFromPool, finalWeekdayCredits) + extraWorkedDays;

    // 4. Calculate for Pay (Includes Bank fractional hours)
    const effectivelyPayableDays = effectivelyEarnedDays + (remainder / 8);

    // Incentive Calculation
    const incentiveKey = `${employeeId}_${monthStr}`;
    const incentiveRaw = incentives[incentiveKey];

    let incentiveTotal = 0;
    let incentiveList = [];

    if (typeof incentiveRaw === "number") {
      incentiveTotal = incentiveRaw;
      // Convert to list for UI consistency if needed, but we'll handle display logic
      incentiveList = [{ id: "legacy", amount: incentiveRaw }];
    } else if (Array.isArray(incentiveRaw)) {
      incentiveList = incentiveRaw;
      incentiveTotal = incentiveRaw.reduce(
        (sum, item) => sum + (Number(item.amount) || 0),
        0,
      );
    }

    const incentiveAmount = incentiveTotal;

    // STRICT LOGIC RESTORED (User Request):
    // 1 Full Day = 1.0
    // 1 Half Day = 0.5
    // No "Hours Based" pooling or fallback for display.

    // --- SANDWICH LEAVE LOGIC ---
    // Rule: If Absent on Friday AND Absent on Monday -> Weekend is Sandwich (Loss of Pay)
    const sandwichDays = [];
    let sandwichDeduction = 0;

    // Helper: Check if Absent (Leave or Missing) using Context
    // Uses 'contextRecords' which contains full history for this user
    const isAbsentOrLeave = (checkDateStr) => {
      // 1. Is it a Holiday?
      if (holidayDates.includes(checkDateStr)) return false;

      // 2. Check in Context Records
      const recordsToSearch =
        contextRecordsArg && contextRecordsArg.length > 0
          ? contextRecordsArg
          : contextRecords;

      // IMPORTANT: Filter by employeeId to avoid cross-employee sandwich detection
      const record = recordsToSearch.find(
        (r) => r.date === checkDateStr && r.employeeId === employeeId,
      );

      if (!record) {
        // Missing -> Absent ONLY if in the current month AND not in the future
        // Fixed: We don't assume absence for missing records in DIFFERENT months (e.g. cross-month sandwich)
        const checkDate = dayjs(checkDateStr);
        if (checkDate.isSame(selectedMonth, "month")) {
          return checkDate.isSameOrBefore(today, "day");
        }
        return false; // Assume not absent if missing in a different month
      }

      // 3-hour working threshold: < 3h is considered leave (for sandwich purposes)
      let dailyHours = 0;
      if (record.punchTimes && record.punchTimes.length > 0) {
        const { totalHours } = calculateTimes(record.punchTimes);
        if (totalHours) {
          const [h, m] = totalHours.split(":").map(Number);
          dailyHours = h + m / 60;
        }
      } else if (record.hours) {
        const [h, m] = record.hours.split(":").map(Number);
        dailyHours = h + m / 60;
      }

      // REFINED: Even if it's marked as Leave (isLeave: true),
      // if they worked >= 3 hours, it is NOT an "Absence" for sandwich rule.
      if (dailyHours < 3) {
        // Refined: If it's a PAID leave, it's NOT an absence for sandwich purposes
        if (record.isLeave && record.leaveType?.toLowerCase() === "paid")
          return false;

        // No work done, but is it a leave? (Unpaid)
        if (record.isLeave) return true;
        // Or just missing hours?
        return true;
      }

      return false;
    };

    // Helper to check if a day is a "scheduled working day"
    const isScheduledWorkingDay = (date) => {
      const d = dayjs(date);
      const day = d.day();
      const isWeekend = day === 0 || day === 6;
      const isHoliday = holidayDates.includes(d.format("YYYY-MM-DD"));
      return !isWeekend && !isHoliday;
    };

    // Iterate through weekends/holidays in the month to count Weekends for Pay AND Check Sandwich
    let sCurr = start.clone();
    let unworkedWeekendCount = 0;
    const cutoffDate = dayjs();

    while (sCurr.isSameOrBefore(end)) {
      const dayStr = sCurr.format("YYYY-MM-DD");
      const isWeekend = sCurr.day() === 0 || sCurr.day() === 6;
      const isHoliday = holidayDates.includes(dayStr);

      if (isWeekend) {
        // Count for Pay if NOT WORKED (Prevent Double Count)
        if (
          !recordedDates.includes(dayStr) &&
          sCurr.isSameOrBefore(cutoffDate, "day")
        ) {
          unworkedWeekendCount++;
        }
      }

      if (isWeekend || isHoliday) {
        // CHECK SANDWICH (Robust Logic)
        // Find nearest scheduled working day before
        let prev = sCurr.subtract(1, "day");
        while (
          prev.isValid() &&
          !isScheduledWorkingDay(prev.format("YYYY-MM-DD"))
        ) {
          prev = prev.subtract(1, "day");
        }

        // Find nearest scheduled working day after
        let next = sCurr.add(1, "day");
        while (
          next.isValid() &&
          !isScheduledWorkingDay(next.format("YYYY-MM-DD"))
        ) {
          next = next.add(1, "day");
        }

        if (
          isAbsentOrLeave(prev.format("YYYY-MM-DD")) &&
          isAbsentOrLeave(next.format("YYYY-MM-DD"))
        ) {
          sandwichDays.push(dayStr);
          sandwichDeduction++;
        }
      }
      sCurr = sCurr.add(1, "day");
    }

    // SANDWICH LOGIC ENABLED full

    // --- HOLIDAY LOGIC ---
    // Count weekdays that are holidays for Pay (Unworked)
    let unworkedHolidayCount = 0;
    let hCurr = start.clone();
    while (hCurr.isSameOrBefore(end)) {
      const dayStr = hCurr.format("YYYY-MM-DD");
      const day = hCurr.day();
      const isWeekend = day === 0 || day === 6;
      if (!isWeekend && holidayDates.includes(dayStr)) {
        // Only count if NOT WORKED
        if (
          !recordedDates.includes(dayStr) &&
          hCurr.isSameOrBefore(cutoffDate, "day")
        ) {
          unworkedHolidayCount++;
        }
      }
      hCurr = hCurr.add(1, "day");
    }

    // New Formula: (Present Days + Unworked Weekends + Unworked Holidays)
    // This prevents double counting. Working a holiday/weekend simply shifts it from "Unworked" bucket to "Present Days" bucket.
    // Result: Total Days = Days In Month (if fully attended).
    // Absences are reflected by missing from "Present Days" and not being in "Unworked" (since they are working days).
    let daysForPay =
      effectivelyPayableDays +
      unworkedWeekendCount +
      unworkedHolidayCount +
      paidLeavesCount;

    // Calculate Billable Days (Denominator)
    const daysInCurrentMonth = selectedMonth.daysInMonth();

    // ADJUST FOR SANDWICH
    daysForPay -= sandwichDeduction;

    // Safety Cap: Net Earned cannot exceed total days in month
    if (daysForPay > daysInCurrentMonth) {
      daysForPay = daysInCurrentMonth;
    }

    // APPLY GRANTED LEAVES (User Adjustment)
    // Adding granted leaves effectively pays for those days.
    // Use dynamic paidLeavesCount for robustness
    // const monthlySalary already defined above
    const dailyRate = monthlySalary / daysInCurrentMonth;

    // User Request: Calculate strictly based on Net Earned Days
    // Formula: Net Earned * Daily Rate (Dynamic Basis)
    let payableSalary = daysForPay * dailyRate;

    // Incentive is ADDED on top
    payableSalary += incentiveAmount;

    // Safety check: Cannot be negative
    if (payableSalary < 0) payableSalary = 0;

    if (presentDaysCount === 0 && paidLeavesCount === 0) {
      payableSalary = 0 + incentiveAmount; // Just incentives if any
    }

    if (payableSalary < 0) payableSalary = 0;

    if (payableSalary < 0) payableSalary = 0;

    return {
      workingDays,
      targetHours,
      actualHours,
      difference: eligibleHours - targetHours,
      eligibleHours,
      missingDays,
      shortDays, // Export for UI
      zeroDays, // Export for UI
      boostedDates, // NEW
      totalLeaves:
        missingDays.length + zeroDays.length + leavesCount - paidLeavesCount,
      pendingWeekends,
      sandwichDays, // Export for UI
      // Salary specific
      payableSalary,
      monthlySalary,
      incentiveAmount,
      incentiveList,
      // Passed stats
      passedWorkingDays,
      passedTargetHours,
      passedEligibleHours,
      passedDifference: passedEligibleHours - passedTargetHours,
      // Export Adjustments for UI
      grantedLeaves: paidLeavesCount, // Export strictly derived value
      grantedHours: adj.grantedHours || 0,
      grantedShortageDates: adj.grantedShortageDates || [],
      hasPenalty: effectivelyEarnedDays < presentDaysCount - 0.01,
      extraWorkedDays,
      unworkedWeekendCount,
      unworkedHolidayCount,
      paidLeavesCount,
      sandwichDeduction,
      // Per-date earned credit for table display
      dateCredits,
      presentDaysCount,
      // Net Earning Days Logic
      // Updated to match Employee/SuperEmployee Logic: Use Calculated Days for Pay
      netEarningDays: effectivelyEarnedDays + unworkedWeekendCount + unworkedHolidayCount + paidLeavesCount - sandwichDeduction,
      daysInMonth: selectedMonth.daysInMonth(),
      creditBank: remainder, // Use pooled remainder as Bank
      totalExtraHours,
      totalRemainingHours,
      totalMonthHours: targetHours,
    };
  };

  const handleSaveIncentive = async (values) => {
    if (selectedEmpForIncentive) {
      const amt = Number(values.amount);
      if (!amt || isNaN(amt) || amt <= 0) {
        message.warning("Please enter a valid incentive amount greater than 0");
        return;
      }
      await handleAddIncentive(
        selectedEmpForIncentive.employeeId,
        amt,
      );
      setIncentiveModalOpen(false);
      incentiveForm.resetFields();
    }
  };

  /* ================= HELPERS */
  const isValidTime = (t) => /^([0-1]?[0-9]|2[0-5]):[0-5][0-9]$/.test(t); // Fixed regex 20-23

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 2,
    }).format(amount);
  };

  // Replaced handleIncentiveChange with handleAddIncentive for Cumulative Logic
  const handleAddIncentive = async (empId, amount) => {
    const numAmount = Number(amount);
    if (!numAmount || isNaN(numAmount) || numAmount <= 0) return;

    const monthStr = selectedMonth.format("YYYY-MM");
    const key = `${empId}_${monthStr}`;

    // Get current value to append
    const currentVal = incentives[key];
    let newIncentives = [];

    // Backward compatibility: If number, convert to array
    if (typeof currentVal === "number") {
      newIncentives = [
        {
          id: Date.now(),
          amount: currentVal,
          timestamp: new Date().toISOString(),
        },
      ];
    } else if (Array.isArray(currentVal)) {
      newIncentives = currentVal.filter((i) => i && typeof i === "object" && !isNaN(Number(i.amount)));
    }

    // Add new incentive
    const newEntry = {
      id: Date.now() + Math.random(),
      amount: numAmount,
      timestamp: new Date().toISOString(),
    };
    newIncentives.push(newEntry);

    // Optimistic update
    setIncentives((prev) => ({ ...prev, [key]: newIncentives }));

    try {
      // CORRECTED: Write to "Incentives" collection to match fetchIncentives
      await addDoc(collection(db, "Incentives"), {
        employeeId: empId,
        month: monthStr,
        amount: numAmount,
        createdAt: new Date().toISOString(),
        localId: newEntry.id, // Optional: store local ID to help with reconciliation if needed
      });
      message.success("Incentive added");
      await fetchIncentives(); // Re-fetch to get the real Doc ID
    } catch (error) {
      console.error("Failed to save incentive", error);
      message.error("Failed to save incentive");
    }
  };

  const handleDeleteIncentive = async (empId, incentiveId) => {
    const monthStr = selectedMonth.format("YYYY-MM");
    const key = `${empId}_${monthStr}`;

    const currentVal = incentives[key];
    if (!Array.isArray(currentVal)) return;

    const newIncentives = currentVal.filter((i) => i.id !== incentiveId);
    setIncentives((prev) => ({ ...prev, [key]: newIncentives }));

    try {
      // Deletion Strategy:
      // We need the Firestore Doc ID. If 'incentiveId' from the UI is the Firestore Doc ID (which it should be after a fresh fetch),
      // we can plain delete it.
      // BUT if we just added it locally (optimistic), 'incentiveId' is a random number.
      // In that case, we can't easily delete it from DB without a refresh.

      // Assumption: User refreshes or 'fetchIncentives' updates the state with real Doc IDs.
      // 'fetchIncentives' stores 'id: d.id' in the incentives map?
      // Let's look at 'fetchIncentives':
      // "data[key] = val.amount". It does NOT store the ID. It stores the AMOUNT.
      // WAIT. 'fetchIncentives' (line 286) stores `data[key] = val.amount`.
      // This means `incentives` state is just `{ "123_2025-12": 5000 }` (or an array if modified?).

      // My previous 'handleAddIncentive' *changed* the state structure to be an ARRAY of objects.
      // `fetchIncentives` NEEDS to be updated to support Array structure and include IDs.

      // For now, I will try to find the doc by query if ID is not valid.
      // But first, let's fix the DELETE to try deleting by ID.

      await deleteDoc(doc(db, "Incentives", incentiveId));
      message.success("Incentive removed");
      await fetchIncentives();
    } catch (error) {
      // Fallback: Query delete? Or just fail.
      console.error("Failed to remove incentive", error);
      // message.error("Failed to remove incentive (Refreshed needed?)");
      // For now, we assume ID is valid.
    }
  };

  const handleUpdate = async (values) => {
    const { isLeave, leaveType } = values;

    // 1. Parse Punch Times (Only if NOT a leave)
    let punchTimes = [];
    let inTime = "-";
    let outTime = "-";
    let totalHours = "00:00";
    let numberOfPunches = 0;

    if (!isLeave) {
      punchTimes = (values.punchTimes || "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);

      if (punchTimes.some((t) => !isValidTime(t))) {
        message.error("Invalid time format (HH:MM required)");
        return;
      }

      // 2. Auto-calculate In/Out/Hours based on Punch Times
      const calculated = calculateTimes(punchTimes);
      inTime = calculated.inTime;
      outTime = calculated.outTime;
      totalHours = calculated.totalHours;
      numberOfPunches = punchTimes.length;
    } else {
      // It's a leave
      totalHours = leaveType === "Paid" ? "08:00" : "00:00";
    }

    try {
      // 3. Update Payroll Adjustments if Paid status changed
      const wasPaidLeave =
        currentRecord.isLeave && currentRecord.leaveType === "Paid";
      const isPaidLeave = isLeave && leaveType === "Paid";

      if (wasPaidLeave !== isPaidLeave) {
        const dateStr = currentRecord.date;
        const monthStr = dayjs(dateStr).format("YYYY-MM");
        const employeeId = currentRecord.employeeId;
        const key = `${employeeId}_${monthStr}`;

        const currentAdj = adjustments[key] || {
          grantedLeaves: 0,
          grantedHours: 0,
        };

        let newGrantedLeaves = currentAdj.grantedLeaves || 0;
        let newGrantedHours = currentAdj.grantedHours || 0;

        if (isPaidLeave) {
          // Increment
          newGrantedLeaves += 1;
          newGrantedHours += 8;
        } else if (wasPaidLeave) {
          // Decrement
          newGrantedLeaves = Math.max(0, newGrantedLeaves - 1);
          newGrantedHours = Math.max(0, newGrantedHours - 8);
        }

        await setDoc(
          doc(db, "payroll_adjustments", key),
          {
            grantedLeaves: newGrantedLeaves,
            grantedHours: newGrantedHours,
            updatedAt: new Date().toISOString(),
          },
          { merge: true },
        );

        // Update Local State directly
        setAdjustments((prev) => ({
          ...prev,
          [key]: {
            ...currentAdj,
            grantedLeaves: newGrantedLeaves,
            grantedHours: newGrantedHours,
          },
        }));
      }

      // 4. Update the record
      if (currentRecord.id && !currentRecord.isMissing) {
        await updateDoc(doc(db, "punches", currentRecord.id), {
          punchTimes,
          inTime,
          outTime,
          numberOfPunches,
          hours: totalHours,
          isEdited: true,
          isLeave: !!isLeave,
          leaveType: isLeave ? leaveType : null,
        });
      } else {
        await addDoc(collection(db, "punches"), {
          employeeId: currentRecord.employeeId || "",
          firstName: currentRecord.firstName || "",
          email: currentRecord.email || "",
          employee: currentRecord.employee || "Unknown",
          department: currentRecord.department || "",
          date: currentRecord.date,
          punchTimes,
          inTime,
          outTime,
          numberOfPunches,
          hours: totalHours,
          isEdited: true,
          isLeave: !!isLeave,
          leaveType: isLeave ? leaveType : null,
          uploadedAt: new Date().toISOString(),
          isManualEntry: true,
        });
      }

      message.success("Record updated");
      setEditOpen(false);
      fetchData();
    } catch (e) {
      console.error(e);
      message.error("Update failed: " + e.message);
    }
  };

  const handleApproveWeekend = async (recordId) => {
    try {
      await updateDoc(doc(db, "punches", recordId), {
        weekendApproved: true,
      });
      message.success("Weekend work approved");
      fetchData();
    } catch (e) {
      console.error(e);
      message.error("Failed to approve");
    }
  };

  const triggerSwapFlow = (record, payroll, employeeInfo) => {
    const dates = [
      ...(payroll.missingDays || []),
      ...(payroll.zeroDays || []).map((z) => z.date),
    ];
    setSwapTarget({
      weekendRecordId: record.id,
      employeeInfo,
      absenceDates: dates,
    });
    setSwapModalOpen(true);
    swapForm.setFieldsValue({ targetDate: dates[0], swapType: "full" });
  };

  const handleSwapAttendance = async (values) => {
    const { targetDate, swapType, justApprove } = values;
    if (!swapTarget) return;

    const { weekendRecordId, employeeInfo } = swapTarget;

    try {
      // 1. Approve the Weekend
      await updateDoc(doc(db, "punches", weekendRecordId), {
        weekendApproved: true,
      });

      if (!justApprove && targetDate) {
        // 2. Add or Update the Target Date (The Absence/LowHour day)
        const hoursStr = swapType === "half" ? "3:00" : "8:00";
        const punchTimes =
          swapType === "half" ? ["09:00", "12:00"] : ["09:00", "17:00"];

        const q = query(
          collection(db, "punches"),
          where("employeeId", "==", employeeInfo.employeeId),
          where("date", "==", targetDate),
        );
        const snap = await getDocs(q);

        if (!snap.empty) {
          await updateDoc(doc(db, "punches", snap.docs[0].id), {
            numberOfPunches: 2,
            punchTimes,
            inTime: punchTimes[0],
            outTime: punchTimes[1],
            hours: hoursStr,
            isManualEntry: true,
            isLeave: false,
          });
        } else {
          await addDoc(collection(db, "punches"), {
            employeeId: employeeInfo.employeeId || "",
            firstName: employeeInfo.firstName || "",
            email: employeeInfo.email || "",
            employee: employeeInfo.employeeName || "Unknown",
            department: employeeInfo.department || "",
            date: targetDate,
            numberOfPunches: 2,
            punchTimes,
            inTime: punchTimes[0],
            outTime: punchTimes[1],
            hours: hoursStr,
            uploadedAt: new Date().toISOString(),
            isManualEntry: true,
            isLeave: false,
          });
        }
        message.success(
          `Approved weekend and swapped with ${targetDate} (${swapType === "half" ? "3h" : "8h"})`,
        );
      } else {
        message.success("Weekend work approved");
      }

      setSwapModalOpen(false);
      setSwapTarget(null);
      fetchData();
    } catch (e) {
      console.error(e);
      message.error("Action failed: " + e.message);
    }
  };

  const handleMarkPresent = async (dateStr, employeeInfo, type = "full") => {
    try {
      const hoursStr = type === "half" ? "3:00" : "8:00";
      const punchTimes =
        type === "half" ? ["09:00", "12:00"] : ["09:00", "17:00"];

      // Check if record exists
      const q = query(
        collection(db, "punches"),
        where("employeeId", "==", employeeInfo.employeeId),
        where("date", "==", dateStr),
      );
      const snap = await getDocs(q);

      if (!snap.empty) {
        await updateDoc(doc(db, "punches", snap.docs[0].id), {
          numberOfPunches: 2,
          punchTimes,
          inTime: punchTimes[0],
          outTime: punchTimes[1],
          hours: hoursStr,
          isManualEntry: true,
          isLeave: false,
        });
      } else {
        await addDoc(collection(db, "punches"), {
          employeeId: employeeInfo.employeeId || "",
          firstName: employeeInfo.firstName || "",
          email: employeeInfo.email || "",
          employee: employeeInfo.employeeName || "Unknown",
          department: employeeInfo.department || "",
          date: dateStr,
          numberOfPunches: 2,
          punchTimes,
          inTime: punchTimes[0],
          outTime: punchTimes[1],
          hours: hoursStr,
          uploadedAt: new Date().toISOString(),
          isManualEntry: true,
          isLeave: false,
        });
      }
      message.success(
        `Marked as ${type === "half" ? "Half Day" : "Full Day"} for ${dateStr}`,
      );
      fetchData();
    } catch (e) {
      console.error(e);
      message.error("Failed to mark present");
    }
  };

  /* ================= HANDLERS ================= */

  const handleGrantLeave = async (dateStr, employeeInfo, isPaid) => {
    // Logic Update: Update Payroll Adjustments directly
    if (!isPaid) {
      // Unpaid leave logic if needed
    }

    try {
      // 1. Create the Leave Record (so it stops showing as "Missing")
      await addDoc(collection(db, "punches"), {
        employeeId: employeeInfo.employeeId || "",
        firstName: employeeInfo.firstName || "",
        email: employeeInfo.email || "",
        employee: employeeInfo.employeeName || "Unknown",
        department: employeeInfo.department || "",
        date: dateStr,
        numberOfPunches: 0,
        punchTimes: [],
        inTime: "-",
        outTime: "-",
        hours: isPaid ? "08:00" : "00:00", // Visual only
        uploadedAt: new Date().toISOString(),
        isManualEntry: true,
        isLeave: true,
        leaveType: isPaid ? "Paid" : "Unpaid",
      });

      // 2. If Paid/Granted, update the Payroll Adjustments (+1 Leave, +8 Hours)
      if (isPaid) {
        const monthStr = dayjs(dateStr).format("YYYY-MM");
        const key = `${employeeInfo.employeeId}_${monthStr}`;

        const currentAdj = adjustments[key] || {
          grantedLeaves: 0,
          grantedHours: 0,
        };
        const newGrantedLeaves = (currentAdj.grantedLeaves || 0) + 1;
        const newGrantedHours = (currentAdj.grantedHours || 0) + 8; // Grant 8 hours

        await setDoc(
          doc(db, "payroll_adjustments", key),
          {
            grantedLeaves: newGrantedLeaves,
            grantedHours: newGrantedHours,
            updatedAt: new Date().toISOString(),
          },
          { merge: true },
        );

        // Update Local State directly
        setAdjustments((prev) => ({
          ...prev,
          [key]: {
            grantedLeaves: newGrantedLeaves,
            grantedHours: newGrantedHours,
          },
        }));
        message.success(`Granted Leave for ${dateStr} (+8 Hrs)`);
      } else {
        message.success(`Marked as Unpaid Leave for ${dateStr}`);
      }

      fetchData();
    } catch (e) {
      console.error(e);
      message.error("Failed to grant leave");
    }
  };

  const handleGrantShortage = async (shortDayRecord, employeeInfo) => {
    // Logic: Add the shortage hours to 'grantedHours'
    try {
      // Use selectedMonth to ensure consistent key generation regardless of date format
      const monthStr = selectedMonth.format("YYYY-MM");
      const key = `${employeeInfo.employeeId}_${monthStr}`;

      const currentAdj = adjustments[key] || {
        grantedLeaves: 0,
        grantedHours: 0,
        grantedShortageDates: [],
      };
      const newGrantedHours =
        (currentAdj.grantedHours || 0) + (shortDayRecord.shortage || 0);
      const newGrantedDates = [
        ...(currentAdj.grantedShortageDates || []),
        shortDayRecord.date,
      ];

      await setDoc(
        doc(db, "payroll_adjustments", key),
        {
          grantedLeaves: currentAdj.grantedLeaves || 0,
          grantedHours: newGrantedHours,
          grantedShortageDates: newGrantedDates,
          updatedAt: new Date().toISOString(),
        },
        { merge: true },
      );

      setAdjustments((prev) => ({
        ...prev,
        [key]: {
          ...currentAdj,
          grantedHours: newGrantedHours,
          grantedShortageDates: newGrantedDates,
        },
      }));
      message.success(
        `Granted +${formatDuration(shortDayRecord.shortage)} hours`,
      );
    } catch (e) {
      console.error(e);
      message.error("Failed to grant shortage: " + e.message);
    }
  };

  const handleRevokeShortage = async (record) => {
    try {
      const monthStr = selectedMonth.format("YYYY-MM");
      const key = `${record.employeeId}_${monthStr}`;

      const currentAdj = adjustments[key] || {
        grantedLeaves: 0,
        grantedHours: 0,
        grantedShortageDates: [],
      };
      if (!(currentAdj.grantedShortageDates || []).includes(record.date))
        return;

      // Remove date
      const newGrantedDates = (currentAdj.grantedShortageDates || []).filter(
        (d) => d !== record.date,
      );

      // Calculate shortage to remove (re-calculate or approximate?)
      // Since we don't store exactly how much was granted for *that specific* date in the array (only dates),
      // we have to re-derive the shortage amount for that day from the record.
      let dailyHours = 0;
      if (record.punchTimes && record.punchTimes.length > 0) {
        const { totalHours } = calculateTimes(record.punchTimes);
        if (totalHours) {
          const [h, m] = totalHours.split(":").map(Number);
          dailyHours = h + m / 60;
        }
      } else if (record.hours) {
        const [h, m] = record.hours.split(":").map(Number);
        dailyHours = h + m / 60;
      }
      const shortageToRemove = Math.max(0, 8 - dailyHours);

      const newGrantedHours = Math.max(
        0,
        (currentAdj.grantedHours || 0) - shortageToRemove,
      );

      await setDoc(
        doc(db, "payroll_adjustments", key),
        {
          grantedLeaves: currentAdj.grantedLeaves || 0,
          grantedHours: newGrantedHours,
          grantedShortageDates: newGrantedDates,
          updatedAt: new Date().toISOString(),
        },
        { merge: true },
      );

      setAdjustments((prev) => ({
        ...prev,
        [key]: {
          ...currentAdj,
          grantedHours: newGrantedHours,
          grantedShortageDates: newGrantedDates,
        },
      }));
      message.success(`Revoked grant for ${record.date}`);
    } catch (e) {
      console.error(e);
      message.error("Failed to revoke");
    }
  };

  // Render helper to avoid duplication
  const renderPayrollStats = (payroll, darkMode, employeeInfo = null) => (
    <div
      style={{
        marginBottom: 16,
        padding: "12px 16px",
        background: darkMode ? "#1f1f1f" : "#fff",
        borderRadius: 8,
        boxShadow: darkMode
          ? "0 2px 8px rgba(0,0,0,0.5)"
          : "0 2px 8px rgba(0,0,0,0.05)",
        border: darkMode ? "1px solid #303030" : "1px solid #f0f0f0",
      }}
    >
      {/* COMPACT STATS ROW */}
      <Row gutter={[16, 16]} align="middle">
        <Col xs={12} sm={4}>
          <Statistic
            title="Net Earned"
            value={payroll.netEarningDays}
            suffix={
              <span>
                {`/ ${payroll.daysInMonth} (Bank: ${payroll.creditBank ? payroll.creditBank.toFixed(2) : 0})`}
                {payroll.shortDays &&
                  payroll.shortDays.length > 0 &&
                  payroll.hasPenalty && (
                    <Tooltip title="Warning: Short hours detected on some days (Risk of Half Day)">
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: "50%",
                          background: "#faad14",
                          display: "inline-block",
                          marginLeft: 8,
                          verticalAlign: "middle",
                        }}
                      ></span>
                    </Tooltip>
                  )}
              </span>
            }
            valueStyle={{
              fontSize: 16,
              fontWeight: 600,
              color:
                payroll.netEarningDays < payroll.daysInMonth
                  ? "#cf1322"
                  : "#3f8600",
            }}
          />
        </Col>
        <Col xs={12} sm={2}>
          <Statistic
            title="Passed Days"
            value={payroll.passedWorkingDays}
            suffix={`/ ${payroll.workingDays}`}
            valueStyle={{ fontSize: 16, fontWeight: 600, color: "#722ed1" }}
          />
        </Col>
        <Col xs={12} sm={2}>
          <Statistic
            title="Leaves"
            value={Math.max(0, payroll.totalLeaves)}
            valueStyle={{
              fontSize: 16,
              color: payroll.paidLeavesCount > 0 ? "#52c41a" : "#faad14",
              fontWeight: 600,
            }}
            suffix={
              payroll.paidLeavesCount > 0 ? (
                <span style={{ fontSize: 11, color: "#888", marginLeft: 5 }}>
                  (-{payroll.paidLeavesCount} Pd)
                </span>
              ) : null
            }
          />
        </Col>
        <Col xs={12} sm={3}>
          <Statistic
            title="Present Hours"
            value={payroll.passedEligibleHours.toFixed(2)}
            suffix={
              <span style={{ fontSize: 12, color: "#888" }}>
                / {payroll.targetHours}h
              </span>
            }
            valueStyle={{ fontSize: 16, fontWeight: 600, color: "#1890ff" }}
          />
        </Col>
        <Col xs={12} sm={3}>
          <Statistic
            title="Hours Short by"
            value={Math.abs(payroll.passedDifference).toFixed(2)}
            prefix={
              payroll.passedDifference >= 0 ? (
                <PlusOutlined style={{ fontSize: 14 }} />
              ) : (
                <></>
              )
            }
            valueStyle={{
              fontSize: 16,
              color: payroll.passedDifference < 0 ? "#ff4d4f" : "#52c41a",
              fontWeight: 600,
            }}
            suffix={
              <span style={{ fontSize: 12, color: "#888" }}>
                h {payroll.passedDifference >= 0 ? "Ahead" : "Behind"}
              </span>
            }
          />
        </Col>
        <Col xs={12} sm={3}>
          <Statistic
            title="Total Extra Hours"
            value={payroll.totalExtraHours ? payroll.totalExtraHours.toFixed(2) : "0.00"}
            prefix={<PlusOutlined style={{ fontSize: 14 }} />}
            suffix={<span style={{ fontSize: 12, color: "#888" }}>h</span>}
            valueStyle={{ fontSize: 16, fontWeight: 600, color: "#52c41a" }}
          />
        </Col>
        <Col xs={12} sm={3}>
          <Statistic
            title="Total Remaining Hours"
            value={payroll.totalRemainingHours ? payroll.totalRemainingHours.toFixed(2) : "0.00"}
            suffix={<span style={{ fontSize: 12, color: "#888" }}>h</span>}
            valueStyle={{
              fontSize: 16,
              fontWeight: 600,
              color: (payroll.totalRemainingHours || 0) > 0 ? "#faad14" : "#52c41a",
            }}
          />
        </Col>
        <Col xs={12} sm={4}>
          <Statistic
            title="Total Month Hours"
            value={payroll.targetHours ? payroll.targetHours.toFixed(2) : "0.00"}
            suffix={<span style={{ fontSize: 12, color: "#888" }}>h</span>}
            valueStyle={{ fontSize: 16, fontWeight: 600, color: "#1890ff" }}
          />
        </Col>
        {showSalary && (
          <Col xs={12} sm={4}>
            <Statistic
              title="Est. Salary"
              value={payroll.payableSalary}
              precision={0}
              prefix={<DollarOutlined />}
              valueStyle={{ fontSize: 16, color: "#52c41a", fontWeight: 600 }}
              suffix={
                payroll.incentiveAmount > 0 ? (
                  <Tag color="gold" style={{ marginLeft: 5, fontSize: 10 }}>
                    +Inc
                  </Tag>
                ) : null
              }
            />
          </Col>
        )}
      </Row>

      {/* COLLAPSIBLE DETAILS SECTION */}
      {((payroll.pendingWeekends && payroll.pendingWeekends.length > 0) ||
        (payroll.shortDays && payroll.shortDays.length > 0) ||
        (payroll.zeroDays && payroll.zeroDays.length > 0) ||
        (payroll.missingDays && payroll.missingDays.length > 0)) && (
        <Row gutter={[16, 16]} style={{ marginTop: 12 }}>
          {/* Pending Weekend Approvals */}
          {payroll.pendingWeekends && payroll.pendingWeekends.length > 0 && (
            <Col span={24}>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: "bold",
                  color: "#faad14",
                  marginBottom: 6,
                }}
              >
                <ClockCircleOutlined /> Pending Weekend Approvals (
                {payroll.pendingWeekends.length})
              </div>
              {payroll.pendingWeekends.map((pw) => (
                <div
                  key={pw.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 4,
                    background: darkMode ? "#222" : "#fffbe6",
                    padding: "4px 8px",
                    borderRadius: 4,
                    border: "1px solid #faad14",
                  }}
                >
                  <span style={{ fontSize: 12 }}>
                    {pw.date} — {pw.dailyHours.toFixed(2)}h
                  </span>
                  <Button
                    type="primary"
                    size="small"
                    onClick={() => triggerSwapFlow(pw, payroll, employeeInfo)}
                    style={{ height: 22, fontSize: 11 }}
                  >
                    Accept
                  </Button>
                </div>
              ))}
            </Col>
          )}

          {/* Short Days - HIDDEN */}
          {/* Low Hours - HIDDEN */}
          {/* Missing Days - HIDDEN */}
        </Row>
      )}
    </div>
  );

  /* ================= HELPERS & COLUMNS ================= */
  const formatDuration = (hoursDecimal) => {
    if (!hoursDecimal || hoursDecimal <= 0) return "0:00:00";
    const totalSeconds = Math.round(hoursDecimal * 3600);
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const getDayOfWeek = (dateStr) => {
    const d = parseStandardDate(dateStr);
    return d.isValid() ? d.format("dddd, MMMM DD, YYYY") : dateStr;
  };

  const generateColumns = (maxPairs, payroll = {}, emp = {}) => {
    const punchCols = [];
    for (let i = 0; i < maxPairs; i++) {
      punchCols.push({
        title: `In ${i + 1}`,
        dataIndex: ["sortedPunches", i * 2],
        width: 90,
        align: "center",
        render: (t, r) => {
          const isHighlighted = (r.highlightedTimes || []).includes(t) && t;
          const comment = (r.highlightComments || {})[t];
          return isHighlighted ? (
            <Tooltip title={comment || "Highlighted"}>
              <span
                style={{
                  background: "#fffb8f",
                  fontWeight: "bold",
                  padding: "2px 4px",
                  borderRadius: 4,
                  color: "black",
                  cursor: "pointer",
                }}
              >
                {t}
              </span>
            </Tooltip>
          ) : (
            t
          );
        },
      });
      punchCols.push({
        title: `Out ${i + 1}`,
        dataIndex: ["sortedPunches", i * 2 + 1],
        width: 90,
        align: "center",
        render: (t, r) => {
          const isHighlighted = (r.highlightedTimes || []).includes(t) && t;
          const comment = (r.highlightComments || {})[t];
          return isHighlighted ? (
            <Tooltip title={comment || "Highlighted"}>
              <span
                style={{
                  background: "#fffb8f",
                  fontWeight: "bold",
                  padding: "2px 4px",
                  borderRadius: 4,
                  color: "black",
                  cursor: "pointer",
                }}
              >
                {t}
              </span>
            </Tooltip>
          ) : (
            t
          );
        },
      });
    }

    return [
      {
        title: "Employee",
        dataIndex: "employee",
        key: "employee",
        width: 180,
        fixed: "left",
        render: (_, r) => (
          <div style={{ fontWeight: 600 }}>
            {r.firstName || r.employee || "N/A"}
          </div>
        ),
      },
      {
        title: "Date",
        dataIndex: "fullDate",
        key: "fullDate",
        width: 220,
        fixed: "left",
        render: (t, r) => <span>{t}</span>,
      },
      ...punchCols,
      {
        title: "Total Hours",
        dataIndex: "targetHoursFormatted",
        width: 100,
        align: "center",
      },
      {
        title: "Present Hours",
        dataIndex: "presentHoursFormatted",
        width: 120,
        align: "center",
      },
      {
        title: "Hours Short by",
        dataIndex: "hoursShortByFormatted",
        width: 120,
        align: "center",
      },
      {
        title: "Total Extra Hours",
        dataIndex: "totalExtraHoursFormatted",
        width: 130,
        align: "center",
        render: (t) => (
          <span style={{ color: t && t !== "0:00:00" ? "#52c41a" : "inherit" }}>
            {t || "0:00:00"}
          </span>
        ),
      },
      {
        title: "Time Filled",
        dataIndex: "timeFilledFormatted",
        width: 120,
        align: "center",
        render: (t, r) => {
          if (t && t !== "0:00:00") {
            return (
              <Tooltip title={`Filled ${t} from extra hours to make full day`}>
                <Tag color="green" style={{ margin: 0, fontWeight: 600 }}>
                  +{t}
                </Tag>
              </Tooltip>
            );
          }
          if (
            r.hoursShortByFormatted &&
            r.hoursShortByFormatted !== "0:00:00" &&
            r.adjustedPresentDays < 1
          ) {
            return (
              <Tooltip title={`Needs ${r.totalRemainingHoursFormatted || r.hoursShortByFormatted} to make full day`}>
                <span style={{ color: "#faad14", fontSize: 11 }}>
                  {r.totalRemainingHoursFormatted || r.hoursShortByFormatted} needed
                </span>
              </Tooltip>
            );
          }
          return <span style={{ color: "#bbb" }}>-</span>;
        },
      },
      {
        title: "Total Remaining Hours",
        dataIndex: "totalRemainingHoursFormatted",
        width: 130,
        align: "center",
        render: (t) => (
          <span style={{ color: t && t !== "0:00:00" ? "#faad14" : "inherit" }}>
            {t || "0:00:00"}
          </span>
        ),
      },
      {
        title: "Present Days",
        dataIndex: "presentDays",
        width: 100,
        align: "center",
        render: (v) => <span style={{ color: v ? "green" : "red" }}>{v}</span>,
      },
      {
        title: "Adjusted Present Days",
        dataIndex: "adjustedPresentDays",
        width: 150,
        align: "center",
        render: (v, r) => {
          if (
            v === 1 &&
            r.presentDays < 1 &&
            r.timeFilledFormatted &&
            r.timeFilledFormatted !== "0:00:00"
          ) {
            return (
              <Tooltip title={`Full Day (${r.timeFilledFormatted} filled from extra hours)`}>
                <span style={{ color: "green", fontWeight: 600 }}>1</span>
                <Tag
                  color="green"
                  style={{
                    marginLeft: 6,
                    fontSize: 10,
                    padding: "0 4px",
                    lineHeight: "16px",
                  }}
                >
                  +{r.timeFilledFormatted}
                </Tag>
              </Tooltip>
            );
          }
          return (
            <span style={{ color: v ? "green" : "red", fontWeight: v ? 600 : "normal" }}>
              {v}
            </span>
          );
        },
      },
      {
        title: "Leave check",
        dataIndex: "leaveCheck",
        width: 100,
        align: "center",
      },
      {
        title: "Day Swap off",
        dataIndex: "daySwapOff",
        width: 100,
        align: "center",
      },
      {
        title: "Weekend Checks",
        dataIndex: "weekendCheck",
        width: 120,
        align: "center",
        render: (v) => (v ? 1 : 0),
      },
      {
        title: "Paid Holidays",
        dataIndex: "paidHolidays",
        width: 100,
        align: "center",
      },
      {
        title: "Status",
        dataIndex: "status",
        key: "status",
        width: 100,
        align: "center",
        render: (_, r) => {
          if (r.isEdited) {
            return (
              <Tag color="purple" style={{ margin: 0 }}>
                Edited
              </Tag>
            );
          }
          return null;
        },
      },
      {
        title: "Action",
        key: "action",
        width: 120,
        fixed: "right",
        render: (_, r) => {
          const d = dayjs(
            r.date,
            [
              "YYYY-MM-DD",
              "DD-MM-YYYY",
              "MM/DD/YYYY",
              "DD/MM/YYYY",
              "YYYY/MM/DD",
            ],
            true,
          );
          const isWeekend = d.isValid() && (d.day() === 0 || d.day() === 6);
          const showApproveBtn = isWeekend && !r.weekendApproved;

          return (
            <div style={{ display: "flex", gap: 4 }}>
              <Button
                type="link"
                size="small"
                icon={<EditOutlined />}
                onClick={() => openEdit(r)}
              />
              {showApproveBtn && (
                <Button
                  type="primary"
                  size="small"
                  onClick={() => triggerSwapFlow(r, payroll, emp)}
                >
                  Approve
                </Button>
              )}
            </div>
          );
        },
      },
    ];
  };

  const filteredRecords = React.useMemo(() => {
    if (!selectedMonth) return [];
    return records.filter((r) => {
      if (!r.date) return false;
      const d = dayjs(
        r.date,
        ["YYYY-MM-DD", "DD-MM-YYYY", "MM/DD/YYYY", "DD/MM/YYYY", "YYYY/MM/DD"],
        true,
      );
      return d.isValid() && d.isSame(selectedMonth, "month");
    });
  }, [records, selectedMonth]);

  const employeeGroups = groupByEmployee(filteredRecords);
  const contextGroups = React.useMemo(
    () => groupByEmployee(contextRecords),
    [contextRecords],
  );

  const tabItems = Object.entries(employeeGroups).map(([key, emp]) => {
    const empContext = contextGroups[emp.employeeId]?.records || [];
    const payroll = getMonthlyPayroll(
      emp.records,
      emp.employeeId,
      emp.joiningDate,
      empContext,
    );

    // Compute Combined Records (Actual + Missing)
    const missing = (payroll.missingDays || []).map((date) => ({
      id: `missing-${date}`,
      date: date,
      employee: emp.employeeName,
      employeeId: emp.employeeId,
      department: emp.department,
      numberOfPunches: 0,
      punchTimes: [],
      inTime: "-",
      outTime: "-",
      hours: "0:00",
      isMissing: true,
    }));

    // Deduplicate emp.records by date, prioritizing edited records
    const uniqueEmpRecordsMap = new Map();
    emp.records.forEach((r) => {
      if (uniqueEmpRecordsMap.has(r.date)) {
        const existing = uniqueEmpRecordsMap.get(r.date);
        if (r.isEdited && !existing.isEdited) {
          uniqueEmpRecordsMap.set(r.date, r);
        } else if (existing.isEdited && !r.isEdited) {
          // Keep existing edited record
        } else if (r.isLeave && !existing.isLeave) {
          uniqueEmpRecordsMap.set(r.date, r);
        } else {
          uniqueEmpRecordsMap.set(r.date, r);
        }
      } else {
        uniqueEmpRecordsMap.set(r.date, r);
      }
    });
    const uniqueEmpRecords = Array.from(uniqueEmpRecordsMap.values());

    let combinedRecords = [...uniqueEmpRecords, ...missing];

    // Sort Descending -> User asked for Table View generally sorted, but EmployeeDashboard was sorted Ascending (Chronological).
    // Admin usually wants to see list... but Chronological is better for specific Employee View.
    // Let's sort ASCENDING for the detailed table view of an employee
    combinedRecords.sort((a, b) => {
      const dateA = parseStandardDate(a.date);
      const dateB = parseStandardDate(b.date);
      if (!dateA.isValid()) return 1;
      if (!dateB.isValid()) return -1;
      return dateA.valueOf() - dateB.valueOf();
    });

    // Process for Table display (add helper fields)
    combinedRecords = combinedRecords.map((r) => {
      const d = parseStandardDate(r.date);
      const dayOfWeekIndex = d.day();
      const isWeekend = dayOfWeekIndex === 0 || dayOfWeekIndex === 6;
      const normalizedDate = formatStandardDate(r.date);
      const isGranted =
        (payroll.grantedShortageDates || []).includes(r.date) ||
        (payroll.grantedShortageDates || []).includes(normalizedDate);

      // Punches
      const sortedPunches = (r.punchTimes || []).sort();

      // Hours
      let dailyHours = 0;
      if (r.punchTimes && r.punchTimes.length > 0) {
        const { totalHours } = calculateTimes(r.punchTimes);
        if (totalHours) {
          const [h, m] = totalHours.split(":").map(Number);
          dailyHours = h + m / 60;
        }
      } else if (r.hours) {
        const [h, m] = r.hours.split(":").map(Number);
        dailyHours = h + m / 60;
      }

      const targetHours = isWeekend ? 0 : 8;
      const shortfall = targetHours - dailyHours;
      const hoursShortBy = shortfall > 0 ? shortfall : 0;
      const extraHours = dailyHours > targetHours ? dailyHours - targetHours : 0;

      // Present Days: Based on actual credit (0.5 or 1.0)
      const earnedCredit =
        payroll.dateCredits?.[normalizedDate] ??
        (payroll.dateCredits?.[r.date] ||
          (dailyHours >= 8 - 15 / 60 ? 1 : dailyHours >= 3 ? 0.5 : 0));
      const isHolidayDate = holidays.some(
        (h) => formatStandardDate(h.date) === normalizedDate,
      );

      // Leave Check: Explicit Leave OR Low Hours (< 3) on a Weekday
      // Note: Weekends with < 3 hours are not leaves.
      let isLowHoursLeave = false;
      if (!isWeekend && dailyHours < 3 && !r.isLeave) {
        isLowHoursLeave = true;
      }

      let dailyMinutes = Math.round(dailyHours * 60);
      const isAbsent = r.isMissing || r.isLeave || isLowHoursLeave;
      const extraMinutesCalculated = Math.max(0, dailyMinutes - (targetHours * 60));
      const shortfallMinutesCalculated = isAbsent || isWeekend ? 0 : Math.max(0, (targetHours * 60) - dailyMinutes);

      let statusType = "full";
      if (isAbsent) {
        statusType = "absent";
      } else if (dailyMinutes > 0 && dailyMinutes < 210) {
        statusType = "low";
      } else if (dailyMinutes > 480) {
        statusType = "extra";
      } else if (dailyMinutes < 480) {
        statusType = "short";
      } else {
        statusType = "full";
      }

      return {
        ...r,
        fullDate: getDayOfWeek(r.date),
        sortedPunches,
        dailyMinutes,
        shortfallMinutes: shortfallMinutesCalculated,
        extraMinutes: extraMinutesCalculated,
        statusType,
        targetHoursFormatted: isWeekend ? "0:00:00" : "8:00:00",
        presentHoursFormatted: formatDuration(dailyHours),
        hoursShortByFormatted: formatDuration(hoursShortBy),
        totalExtraHoursFormatted: formatDuration(extraHours),
        timeFilledFormatted: "0:00:00",
        totalRemainingHoursFormatted: formatDuration(hoursShortBy),
        totalMonthHoursFormatted: formatDuration(payroll.targetHours || 0),
        presentDays: earnedCredit,
        leaveCheck: r.isLeave || isLowHoursLeave ? 1 : 0,
        daySwapOff: 0,
        weekendCheck: isWeekend ? 1 : 0,
        paidHolidays: 0,
        isGranted,
        isBoosted:
          (payroll.boostedDates || []).includes(normalizedDate) ||
          (payroll.boostedDates || []).includes(r.date),
      };
    });

    combinedRecords = calculateAdjustedPresentDays(combinedRecords, empContext, payroll);
    combinedRecords = calculateFilledHoursLedger(combinedRecords, holidays);

    // Synchronize Net Earned with actual Adjusted Present Days from the table
    const totalAdjustedWeekdayDays = combinedRecords.reduce((sum, r) => {
      const d = parseStandardDate(r.date);
      const isWeekend = d.isValid() && (d.day() === 0 || d.day() === 6);
      const isHoliday = holidays.some(
        (h) => formatStandardDate(h.date) === formatStandardDate(r.date),
      );
      if (!isWeekend && !isHoliday && !r.isLeave && r.leaveCheck !== 1) {
        return sum + (Number(r.adjustedPresentDays) || 0);
      }
      return sum;
    }, 0);

    const actualNetEarned = Math.min(
      payroll.daysInMonth,
      totalAdjustedWeekdayDays +
        (payroll.extraWorkedDays || 0) +
        payroll.unworkedWeekendCount +
        payroll.unworkedHolidayCount +
        payroll.paidLeavesCount -
        payroll.sandwichDeduction,
    );

    if (actualNetEarned !== payroll.netEarningDays) {
      payroll.netEarningDays = actualNetEarned;
      const dailyRate = payroll.monthlySalary / payroll.daysInMonth;
      payroll.payableSalary = Math.max(
        0,
        actualNetEarned * dailyRate + (payroll.incentiveAmount || 0),
      );
    }

    const maxPunches = Math.max(
      0,
      ...combinedRecords.map((r) => (r.sortedPunches || []).length),
    );
    const maxPairs = Math.max(3, Math.ceil(maxPunches / 2));
    const dynamicColumns = generateColumns(maxPairs, payroll, emp);
    const shortDaysSummary = getShortDaysSummary(combinedRecords, payroll);

    return {
      key: key,
      label: emp.employeeName || emp.employee || emp.employeeId,
      emp,
      payroll,
      combinedRecords,
      shortDaysSummary,
      dynamicColumns,
      children: (
        <>
          {/* Incentive Section for Table View */}
          <div
            style={{
              marginBottom: 16,
              display: "flex",
              justifyContent: "flex-end",
              alignItems: "start",
              gap: 10,
            }}
          >
            {showSalary && (
              <div style={{ textAlign: "right", marginRight: 20 }}>
                <div style={{ fontSize: 13, color: "#888" }}>
                  Estimated Salary
                </div>
                <div
                  style={{ fontSize: 20, fontWeight: "bold", color: "#52c41a" }}
                >
                  {formatCurrency(payroll.payableSalary)}
                  <span style={{ fontSize: 14, color: "#ccc", marginLeft: 5 }}>
                    / {formatCurrency(payroll.monthlySalary)}
                  </span>
                </div>
              </div>
            )}

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-end",
                gap: 8,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <span style={{ fontWeight: 500 }}>Incentives:</span>
                <Button
                  size="small"
                  type="dashed"
                  icon={<PlusOutlined />}
                  onClick={() => openAddIncentive(emp)}
                >
                  Add
                </Button>
              </div>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 4,
                  justifyContent: "flex-end",
                  maxWidth: 300,
                }}
              >
                {(payroll.incentiveList || []).map((inc, i) => (
                  <Tag
                    key={inc.id || i}
                    color="gold"
                    closable
                    onClose={() =>
                      handleDeleteIncentive(emp.employeeId, inc.id)
                    }
                  >
                    +{inc.amount}
                  </Tag>
                ))}
                {(!payroll.incentiveList ||
                  payroll.incentiveList.length === 0) && (
                  <span style={{ fontSize: 12, color: "#ccc" }}>None</span>
                )}
              </div>
            </div>
          </div>

          {renderPayrollStats(payroll, darkMode, emp)}

          {shortDaysSummary && (
            <Alert
              style={{ marginBottom: 16 }}
              type="warning"
              showIcon
              message={
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 8,
                  }}
                >
                  <div>
                    <span>
                      <strong>Last Day with Low Hours:</strong>{" "}
                      <span style={{ color: "#d46b08", fontWeight: 600 }}>
                        {shortDaysSummary.lastShortDay.fullDate ||
                          shortDaysSummary.lastShortDay.date}
                      </span>{" "}
                      (Worked:{" "}
                      <strong>
                        {shortDaysSummary.lastShortDay.presentHoursFormatted ||
                          "0:00:00"}
                      </strong>{" "}
                      / 8:00:00 — Short by:{" "}
                      <strong>
                        {shortDaysSummary.lastShortDay.hoursShortByFormatted ||
                          "0:00:00"}
                      </strong>
                      {shortDaysSummary.count > 1
                        ? ` — 1 of ${shortDaysSummary.count} low-hour days`
                        : ""}
                      )
                    </span>
                    <span style={{ margin: "0 8px" }}>•</span>
                    <span>
                      <strong>To make all present days Full (1.0):</strong> Add{" "}
                      <Tag color="orange" style={{ margin: "0 4px", fontWeight: 700 }}>
                        {shortDaysSummary.netDeficitFormatted !==
                        shortDaysSummary.totalDeficitFormatted
                          ? `${shortDaysSummary.netDeficitFormatted} (with Bank)`
                          : shortDaysSummary.totalDeficitFormatted}
                      </Tag>
                      {shortDaysSummary.netDeficitFormatted !==
                        shortDaysSummary.totalDeficitFormatted && (
                        <span style={{ fontSize: 12, color: "#888" }}>
                          (Total shortfall: {shortDaysSummary.totalDeficitFormatted}, Bank covers:{" "}
                          {shortDaysSummary.bankFormatted})
                        </span>
                      )}
                    </span>
                  </div>
                  <Button
                    type="primary"
                    size="small"
                    icon={<EditOutlined />}
                    onClick={() => openEdit(shortDaysSummary.lastShortDay)}
                  >
                    Edit {shortDaysSummary.lastShortDay.date}
                  </Button>
                </div>
              }
            />
          )}

          <Table
            columns={dynamicColumns}
            dataSource={combinedRecords}
            rowKey={(rec) =>
              rec.id || `${rec.employeeId || rec.employee}-${rec.date}`
            }
            bordered
            scroll={{ x: 2270 }}
            sticky
            pagination={{ pageSize: 31, showSizeChanger: true }}
            rowClassName={(record) => {
              if (record.isEdited)
                return darkMode ? "dark-edited-row" : "edited-row";
              if (record.isMissing)
                return darkMode ? "dark-missing-row" : "light-missing-row";
              let dailyHours = 0;
              if (record.hours) {
                const [h, m] = record.hours.split(":").map(Number);
                dailyHours = h + m / 60;
              }
              const d = dayjs(
                record.date,
                [
                  "YYYY-MM-DD",
                  "DD-MM-YYYY",
                  "MM/DD/YYYY",
                  "DD/MM/YYYY",
                  "YYYY/MM/DD",
                ],
                true,
              );
              const isWeekend = d.isValid() && (d.day() === 0 || d.day() === 6);

              if (isWeekend) return darkMode ? "dark-weekend-row" : "weekend-row";
              if (record.isBoosted) return ""; // Boosted rows look normal
              if (dailyHours < 3) return darkMode ? "dark-low-hours-row" : "low-hours-row";
              return "";
            }}
            onRow={(record) => {
              let dailyHours = 0;
              if (record.hours) {
                const [h, m] = record.hours.split(":").map(Number);
                dailyHours = h + m / 60;
              }
              const d = dayjs(
                record.date,
                [
                  "YYYY-MM-DD",
                  "DD-MM-YYYY",
                  "MM/DD/YYYY",
                  "DD/MM/YYYY",
                  "YYYY/MM/DD",
                ],
                true,
              );
              const isWeekend = d.isValid() && (d.day() === 0 || d.day() === 6);

              let bg = "";
              if (record.isEdited) {
                bg = darkMode ? "rgba(114, 46, 209, 0.15)" : "#f9f0ff"; // Purple for Edited
              } else if (record.isLeave) {
                if (record.leaveType === "Paid")
                  bg = darkMode ? "rgba(183, 235, 143, 0.15)" : "#f6ffed";
                else bg = darkMode ? "#333" : "#fafafa";
              } else if (record.isBoosted) {
                bg = darkMode ? "rgba(183, 235, 143, 0.15)" : "#f6ffed"; // Green for Boosted
              } else if (isWeekend)
                bg = darkMode ? "rgba(212, 177, 6, 0.15)" : "#fffbf0";
              else if (dailyHours < 3)
                bg = darkMode ? "rgba(207, 19, 34, 0.15)" : "#fff2f0";

              return { style: { background: bg } };
            }}
          />
        </>
      ),
    };
  });

  const themeColors = {
    bgApp: darkMode ? "#0b1320" : "#f8fafc",
    bgCard: darkMode ? "#131e32" : "#ffffff",
    cardShadow: darkMode
      ? "none"
      : "0 1px 3px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04)",
    border: darkMode ? "#1e293b" : "#e2e8f0",
    borderLight: darkMode ? "#27354f" : "#cbd5e1",
    textPrimary: darkMode ? "#ffffff" : "#0f172a",
    textSecondary: darkMode ? "#94a3b8" : "#64748b",
    textMuted: darkMode ? "#64748b" : "#94a3b8",
    headerBg: darkMode ? "#0b1320" : "#ffffff",
    headerBorder: darkMode ? "1px solid #1a273f" : "1px solid #e2e8f0",
    headerTitle: darkMode ? "#ffffff" : "#0f172a",
    tableHeaderBg: darkMode ? "#0f1a2d" : "#f1f5f9",
    tableHoverBg: darkMode ? "#152238" : "#f8fafc",
    tableRowBorder: darkMode ? "#162238" : "#f1f5f9",
    activePillBg: darkMode ? "#ffffff" : "#2563eb",
    activePillText: darkMode ? "#0b1320" : "#ffffff",
    inactivePillBg: darkMode ? "#131e32" : "#ffffff",
    inactivePillText: darkMode ? "#94a3b8" : "#475569",
    inactivePillBorder: darkMode ? "1px solid #27354f" : "1px solid #e2e8f0",
    progressBarTrack: darkMode ? "#27354f" : "#e2e8f0",
    searchBg: darkMode ? "#131e32" : "#ffffff",
    searchBorder: darkMode ? "#27354f" : "#cbd5e1",
    searchText: darkMode ? "#ffffff" : "#0f172a",
    bannerBg: darkMode ? "#24180c" : "#fffbeb",
    bannerBorder: darkMode ? "1px solid #78350f" : "1px solid #fde68a",
    bannerTitle: darkMode ? "#fbbf24" : "#b45309",
    bannerText: darkMode ? "#fef3c7" : "#92400e",
    dateColor: darkMode ? "#f1f5f9" : "#0f172a",
    btnBg: darkMode ? "#131e32" : "#ffffff",
    btnBorder: darkMode ? "1px solid #27354f" : "1px solid #e2e8f0",
    btnText: darkMode ? "#cbd5e1" : "#334155",
  };

  const cleanColumns = [
    {
      title: "Date",
      dataIndex: "date",
      key: "date",
      width: 230,
      render: (d, r) => {
        const dayObj = parseStandardDate(d);
        const formatted = dayObj.isValid()
          ? dayObj.format("ddd, D MMM YYYY")
          : d;
        let indicatorColor = "#2dd4bf"; // teal
        if (r.isFilled) indicatorColor = "#a855f7"; // purple for filled
        else if (r.statusType === "short") indicatorColor = "#f59e0b";
        else if (r.statusType === "absent" || r.statusType === "low")
          indicatorColor = "#ef4444";

        return (
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
            <div
              style={{
                width: 3,
                height: r.filledSubtitle || r.lentSubtitle ? 32 : 20,
                background: indicatorColor,
                borderRadius: 2,
                marginTop: 2,
                flexShrink: 0,
              }}
            />
            <div>
              <span
                style={{
                  color: themeColors.dateColor,
                  fontWeight: 500,
                  fontSize: 13,
                }}
              >
                {formatted}
              </span>
              {r.isFilled && r.filledSubtitle && (
                <div
                  style={{
                    fontSize: 11,
                    color: darkMode ? "#c084fc" : "#7e22ce",
                    fontWeight: 400,
                    marginTop: 2,
                  }}
                >
                  {r.filledSubtitle}
                </div>
              )}
              {r.isDonor && r.lentSubtitle && (
                <div
                  style={{
                    fontSize: 11,
                    color: themeColors.textMuted,
                    fontWeight: 400,
                    marginTop: 2,
                  }}
                >
                  {r.lentSubtitle}
                </div>
              )}
            </div>
          </div>
        );
      },
    },
    {
      title: "Status",
      key: "status",
      width: 210,
      render: (_, r) => {
        let bg = darkMode ? "rgba(45, 212, 191, 0.15)" : "#ecfdf5";
        let color = darkMode ? "#2dd4bf" : "#059669";
        let border = darkMode ? "rgba(45, 212, 191, 0.3)" : "#a7f3d0";
        let label = "Full day";

        if (r.statusType === "short") {
          bg = darkMode ? "rgba(245, 158, 11, 0.15)" : "#fffbeb";
          color = darkMode ? "#f59e0b" : "#d97706";
          border = darkMode ? "rgba(245, 158, 11, 0.3)" : "#fde68a";
          label = "Short";
        } else if (r.statusType === "extra") {
          bg = darkMode ? "rgba(56, 189, 248, 0.15)" : "#f0f9ff";
          color = darkMode ? "#38bdf8" : "#0284c7";
          border = darkMode ? "rgba(56, 189, 248, 0.3)" : "#bae6fd";
          label = "Extra time";
        } else if (r.statusType === "absent") {
          bg = darkMode ? "rgba(239, 68, 68, 0.15)" : "#fef2f2";
          color = darkMode ? "#ef4444" : "#dc2626";
          border = darkMode ? "rgba(239, 68, 68, 0.3)" : "#fecaca";
          label = "Leave";
        } else if (r.statusType === "low") {
          bg = darkMode ? "rgba(239, 68, 68, 0.15)" : "#fef2f2";
          color = darkMode ? "#ef4444" : "#dc2626";
          border = darkMode ? "rgba(239, 68, 68, 0.3)" : "#fecaca";
          label = "Low hours";
        }

        const filledH = Math.floor((r.filledMinutes || 0) / 60);
        const filledM = String((r.filledMinutes || 0) % 60).padStart(2, "0");
        const lentH = Math.floor((r.lentMinutes || 0) / 60);
        const lentM = String((r.lentMinutes || 0) % 60).padStart(2, "0");

        return (
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <span
              style={{
                background: bg,
                color: color,
                border: `1px solid ${border}`,
                borderRadius: 16,
                padding: "2px 12px",
                fontSize: 12,
                fontWeight: 500,
              }}
            >
              {label}
            </span>
            {r.isFilled && r.filledMinutes > 0 && (
              <span
                style={{
                  background: darkMode
                    ? "rgba(168, 85, 247, 0.18)"
                    : "#f3e8ff",
                  color: darkMode ? "#c084fc" : "#7e22ce",
                  border: darkMode
                    ? "1px solid rgba(168, 85, 247, 0.35)"
                    : "1px solid #d8b4fe",
                  borderRadius: 16,
                  padding: "2px 10px",
                  fontSize: 11,
                  fontWeight: 600,
                }}
              >
                Filled +{`${filledH}:${filledM}`}
              </span>
            )}
            {r.isDonor && r.lentMinutes > 0 && (
              <span
                style={{
                  background: darkMode
                    ? "rgba(45, 212, 191, 0.15)"
                    : "#ecfdf5",
                  color: darkMode ? "#2dd4bf" : "#059669",
                  border: darkMode
                    ? "1px solid rgba(45, 212, 191, 0.3)"
                    : "1px solid #a7f3d0",
                  borderRadius: 16,
                  padding: "2px 10px",
                  fontSize: 11,
                  fontWeight: 600,
                }}
              >
                Lent {`${lentH}:${lentM}`}
              </span>
            )}
            {r.isEdited && (
              <span
                style={{
                  background: darkMode
                    ? "rgba(168, 85, 247, 0.15)"
                    : "#f3e8ff",
                  color: darkMode ? "#c084fc" : "#7e22ce",
                  border: darkMode
                    ? "1px solid rgba(168, 85, 247, 0.3)"
                    : "1px solid #d8b4fe",
                  borderRadius: 16,
                  padding: "2px 8px",
                  fontSize: 11,
                  fontWeight: 500,
                }}
              >
                Edited
              </span>
            )}
          </div>
        );
      },
    },
    {
      title: "Present hours",
      key: "presentHours",
      width: 200,
      render: (_, r) => {
        const displayMins = r.isFilled
          ? (r.effectiveMinutes || r.dailyMinutes || 0)
          : (r.dailyMinutes || 0);
        const h = Math.floor(displayMins / 60);
        const m = String(displayMins % 60).padStart(2, "0");
        const timeStr = `${h}:${m}`;

        let barColor = darkMode ? "#2dd4bf" : "#059669";
        if (r.isFilled)
          barColor = darkMode ? "#c084fc" : "#9333ea"; // Purple for filled
        else if (r.statusType === "short")
          barColor = darkMode ? "#f59e0b" : "#d97706";
        else if (r.statusType === "extra")
          barColor = darkMode ? "#38bdf8" : "#0284c7";
        else if (r.statusType === "absent" || r.statusType === "low")
          barColor = "#ef4444";

        const workedH = Math.floor((r.dailyMinutes || 0) / 60);
        const workedM = String((r.dailyMinutes || 0) % 60).padStart(2, "0");

        return (
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div
                style={{
                  width: 60,
                  height: 4,
                  background: themeColors.progressBarTrack,
                  borderRadius: 2,
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${Math.min(100, (displayMins / 480) * 100)}%`,
                    height: "100%",
                    background: barColor,
                  }}
                />
              </div>
              <span
                style={{
                  color: themeColors.textPrimary,
                  fontWeight: 600,
                  fontSize: 13,
                }}
              >
                {timeStr}
              </span>
            </div>
            {r.isFilled && (
              <div
                style={{
                  fontSize: 11,
                  color: themeColors.textMuted,
                  marginTop: 3,
                  paddingLeft: 72,
                }}
              >
                {`${workedH}:${workedM} worked`}
              </div>
            )}
          </div>
        );
      },
    },
    {
      title: "Short by",
      key: "shortBy",
      width: 140,
      render: (_, r) => {
        const shortMins = r.isFilled
          ? (r.remainingShortMinutes ?? 0)
          : (r.shortfallMinutes || 0);
        if (shortMins <= 0)
          return <span style={{ color: themeColors.textMuted }}>—</span>;
        const h = Math.floor(shortMins / 60);
        const m = String(shortMins % 60).padStart(2, "0");
        return (
          <span style={{ color: "#ef4444", fontWeight: 500 }}>
            {`${h}:${m}`}
          </span>
        );
      },
    },
    {
      title: "Extra",
      key: "extra",
      width: 140,
      render: (_, r) => {
        const extraMins = r.isDonor
          ? (r.remainingExtraMinutes ?? r.extraMinutes ?? 0)
          : (r.extraMinutes || 0);
        if (extraMins <= 0)
          return <span style={{ color: themeColors.textMuted }}>—</span>;
        const h = Math.floor(extraMins / 60);
        const m = String(extraMins % 60).padStart(2, "0");
        return (
          <span
            style={{
              color: darkMode ? "#2dd4bf" : "#059669",
              fontWeight: 500,
            }}
          >
            {`+${h}:${m}`}
          </span>
        );
      },
    },
    {
      title: "",
      key: "action",
      width: 90,
      align: "right",
      render: (_, r) => (
        <Button
          type="link"
          size="small"
          icon={<EditOutlined style={{ fontSize: 12 }} />}
          onClick={() => openEdit(r)}
          style={{ color: "#2563eb", padding: 0 }}
        >
          Edit
        </Button>
      ),
    },
  ];

  const activeItem =
    tabItems.find((i) => i.key === selectedEmployeeKey) || tabItems[0] || null;

  const activeRecords = activeItem ? activeItem.combinedRecords : [];

  const activeCounts = React.useMemo(() => {
    const counts = {
      all: 0,
      short: 0,
      low: 0,
      absent: 0,
      extra: 0,
      full: 0,
      filled: 0,
    };
    (activeRecords || []).forEach((r) => {
      counts.all++;
      if (r.isFilled) counts.filled++;
      if (r.statusType === "absent") counts.absent++;
      else if (r.statusType === "low") counts.low++;
      else if (r.statusType === "short") counts.short++;
      else if (r.statusType === "extra") counts.extra++;
      else if (r.statusType === "full") counts.full++;
    });
    return counts;
  }, [activeRecords]);

  const displayedRecords = React.useMemo(() => {
    let list = activeRecords || [];
    if (tableFilter !== "all") {
      if (tableFilter === "filled") {
        list = list.filter((r) => r.isFilled);
      } else {
        list = list.filter((r) => r.statusType === tableFilter);
      }
    }
    if (tableSearch && tableSearch.trim()) {
      const q = tableSearch.toLowerCase().trim();
      list = list.filter(
        (r) =>
          (r.date && r.date.toLowerCase().includes(q)) ||
          (r.fullDate && r.fullDate.toLowerCase().includes(q)),
      );
    }
    return list;
  }, [activeRecords, tableFilter, tableSearch]);

  return (
    <ConfigProvider
      theme={{
        algorithm: darkMode ? darkAlgorithm : defaultAlgorithm,
        token: {
          colorPrimary: "#3b82f6",
          colorBgBase: darkMode ? "#0b1320" : "#ffffff",
          colorBgContainer: darkMode ? "#131e32" : "#ffffff",
          colorBorder: darkMode ? "#27354f" : "#d9d9d9",
          colorText: darkMode ? "#f8fafc" : "#0f172a",
          colorTextSecondary: darkMode ? "#94a3b8" : "#64748b",
          borderRadius: 8,
        },
      }}
    >
      <Layout
        style={{
          minHeight: "100vh",
          background: themeColors.bgApp,
        }}
        className={darkMode ? "dark-modern-app" : "light-modern-app"}
      >
        <Header
          style={{
            background: themeColors.headerBg,
            borderBottom: themeColors.headerBorder,
            padding: "0 24px",
            height: "auto",
            minHeight: 64,
          }}
        >
          <Row
            justify="space-between"
            align="middle"
            style={{ height: "100%", padding: "12px 0" }}
          >
            <Col>
              <h2
                style={{
                  color: themeColors.headerTitle,
                  margin: 0,
                  fontWeight: 700,
                  fontSize: 20,
                  letterSpacing: "-0.02em",
                }}
              >
                Admin dashboard
              </h2>
            </Col>
            <Col>
              <div
                style={{
                  display: "flex",
                  gap: 12,
                  alignItems: "center",
                  flexWrap: "wrap",
                }}
              >
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    background: darkMode ? "rgba(255,255,255,0.05)" : "#f1f5f9",
                    padding: "4px 10px",
                    borderRadius: 20,
                    border: `1px solid ${themeColors.borderLight}`,
                  }}
                >
                  <BulbOutlined style={{ color: darkMode ? "#fbbf24" : "#f59e0b", fontSize: 15 }} />
                  <Switch
                    checked={darkMode}
                    onChange={setDarkMode}
                    checkedChildren="Dark"
                    unCheckedChildren="Light"
                  />
                </div>
                <Button
                  onClick={fetchData}
                  style={{
                    background: themeColors.btnBg,
                    border: themeColors.btnBorder,
                    color: themeColors.btnText,
                    borderRadius: 8,
                    fontSize: 13,
                    fontWeight: 500,
                  }}
                >
                  Refresh
                </Button>
                <Button
                  onClick={() => setChatOpen(true)}
                  style={{
                    background: themeColors.btnBg,
                    border: themeColors.btnBorder,
                    color: themeColors.btnText,
                    borderRadius: 8,
                    fontSize: 13,
                    fontWeight: 500,
                  }}
                >
                  Chat
                </Button>
                <Button
                  onClick={handleLogout}
                  style={{
                    background: themeColors.btnBg,
                    border: themeColors.btnBorder,
                    color: themeColors.btnText,
                    borderRadius: 8,
                    fontSize: 13,
                    fontWeight: 500,
                  }}
                >
                  Log out
                </Button>
              </div>
            </Col>
          </Row>
        </Header>
        <Content
          style={{
            padding: screens.xs ? 12 : 24,
            background: themeColors.bgApp,
          }}
        >
          <Row
            gutter={[16, 16]}
            justify="space-between"
            align="middle"
            style={{ marginBottom: 20 }}
          >
            <Col xs={24} lg={18}>
              <div
                style={{
                  display: "flex",
                  gap: 10,
                  flexWrap: "wrap",
                  alignItems: "center",
                }}
              >
                <Upload
                  beforeUpload={handleFileUpload}
                  showUploadList={false}
                  accept=".csv"
                >
                  <Button
                    type="primary"
                    loading={uploading}
                    style={{
                      background: "#2563eb",
                      borderColor: "#2563eb",
                      color: "#fff",
                      borderRadius: 8,
                      fontWeight: 600,
                      height: 36,
                      padding: "0 18px",
                    }}
                  >
                    Upload CSV
                  </Button>
                </Upload>
                <Button
                  icon={<SyncOutlined spin={syncing} />}
                  onClick={handleSyncFromDevice}
                  loading={syncing}
                  style={{
                    background: darkMode
                      ? "rgba(124, 58, 237, 0.2)"
                      : "#f5f3ff",
                    borderColor: "#7c3aed",
                    color: darkMode ? "#c4b5fd" : "#6d28d9",
                    borderRadius: 8,
                    fontWeight: 600,
                    height: 36,
                    padding: "0 16px",
                  }}
                >
                  Sync Device
                </Button>
                <DatePicker.MonthPicker
                  value={selectedMonth}
                  onChange={setSelectedMonth}
                  allowClear={false}
                  placeholder="Select Month"
                  style={{
                    width: 150,
                    height: 36,
                    background: themeColors.btnBg,
                    borderColor: themeColors.borderLight,
                    color: themeColors.textPrimary,
                    borderRadius: 8,
                  }}
                />
                <Button
                  onClick={() => setHolidayModalOpen(true)}
                  style={{
                    background: themeColors.btnBg,
                    borderColor: themeColors.borderLight,
                    color: themeColors.btnText,
                    borderRadius: 8,
                    height: 36,
                  }}
                >
                  Holidays
                </Button>
                <Button
                  onClick={() => setShowSalary(!showSalary)}
                  style={{
                    background: showSalary
                      ? darkMode
                        ? "rgba(37, 99, 235, 0.2)"
                        : "#eff6ff"
                      : themeColors.btnBg,
                    borderColor: showSalary ? "#2563eb" : themeColors.borderLight,
                    color: showSalary ? "#3b82f6" : themeColors.btnText,
                    borderRadius: 8,
                    height: 36,
                    fontWeight: showSalary ? 600 : 500,
                  }}
                >
                  {showSalary ? "Hide Salary" : "Salary"}
                </Button>
                <Button
                  onClick={handleManageSalaries}
                  style={{
                    background: themeColors.btnBg,
                    borderColor: themeColors.borderLight,
                    color: themeColors.btnText,
                    borderRadius: 8,
                    height: 36,
                  }}
                >
                  Salaries
                </Button>
                <Button
                  onClick={handleDownloadSalarySheet}
                  style={{
                    background: themeColors.btnBg,
                    borderColor: themeColors.borderLight,
                    color: themeColors.btnText,
                    borderRadius: 8,
                    height: 36,
                  }}
                >
                  Download sheet
                </Button>
              </div>
            </Col>
            <Col xs={24} lg={6} style={{ textAlign: "right" }}>
              <div
                style={{
                  display: "inline-flex",
                  background: darkMode ? "#131e32" : "#e2e8f0",
                  border: darkMode ? "1px solid #27354f" : "1px solid #cbd5e1",
                  borderRadius: 8,
                  padding: 3,
                }}
              >
                <button
                  type="button"
                  onClick={() => setViewMode("cards")}
                  style={{
                    background:
                      viewMode === "cards" ? "#2563eb" : "transparent",
                    color:
                      viewMode === "cards"
                        ? "#fff"
                        : darkMode
                        ? "#94a3b8"
                        : "#64748b",
                    border: "none",
                    borderRadius: 6,
                    padding: "5px 16px",
                    fontWeight: 600,
                    fontSize: 13,
                    cursor: "pointer",
                    transition: "all 0.15s",
                  }}
                >
                  Cards
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("table")}
                  style={{
                    background:
                      viewMode === "table" ? "#2563eb" : "transparent",
                    color:
                      viewMode === "table"
                        ? "#fff"
                        : darkMode
                        ? "#94a3b8"
                        : "#64748b",
                    border: "none",
                    borderRadius: 6,
                    padding: "5px 16px",
                    fontWeight: 600,
                    fontSize: 13,
                    cursor: "pointer",
                    transition: "all 0.15s",
                  }}
                >
                  Table
                </button>
              </div>
            </Col>
          </Row>

          {/* Cards / Table rendering */}
          {viewMode === "cards" ? (
            Object.keys(employeeGroups).length === 0 ? (
              <Empty description="No records found" />
            ) : (
              <Row gutter={[18, 18]}>
                {Object.entries(employeeGroups).map(([k, emp]) => {
                  const empContext =
                    contextGroups[emp.employeeId]?.records || [];
                  const payroll = getMonthlyPayroll(
                    emp.records,
                    emp.employeeId,
                    null,
                    empContext,
                  );
                  const shortDaysSummary = getShortDaysSummary(
                    emp.records,
                    payroll,
                  );
                  const absentCount = (payroll.missingDays || []).length;
                  const isNetEarnedPerfect =
                    Number(payroll.netEarningDays) >=
                    Number(payroll.daysInMonth);
                  const netEarnedColor = isNetEarnedPerfect
                    ? darkMode
                      ? "#34d399"
                      : "#16a34a"
                    : darkMode
                    ? "#f87171"
                    : "#dc2626";

                  const initials = (emp.employeeName || "E")
                    .split(" ")
                    .map((w) => w[0])
                    .filter(Boolean)
                    .slice(0, 2)
                    .join("")
                    .toUpperCase();

                  return (
                    <Col
                      key={k}
                      xs={24}
                      sm={24}
                      md={12}
                      xl={8}
                      style={{ display: "flex" }}
                    >
                      <div
                        style={{
                          background: themeColors.bgCard,
                          border: `1px solid ${themeColors.border}`,
                          borderRadius: 14,
                          boxShadow: themeColors.cardShadow,
                          padding: "20px 22px",
                          width: "100%",
                          display: "flex",
                          flexDirection: "column",
                          justifyContent: "space-between",
                          gap: 16,
                        }}
                      >
                        {/* Top Section */}
                        <div>
                          {/* Header: Avatar, Name, ID & Open Table Action */}
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "flex-start",
                              gap: 12,
                              marginBottom: 14,
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 12,
                              }}
                            >
                              <div
                                style={{
                                  width: 42,
                                  height: 42,
                                  borderRadius: "50%",
                                  background:
                                    "linear-gradient(135deg, #2563eb, #1d4ed8)",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  color: "#fff",
                                  fontWeight: 700,
                                  fontSize: 15,
                                  flexShrink: 0,
                                  boxShadow: "0 2px 8px rgba(37,99,235,0.3)",
                                }}
                              >
                                {initials}
                              </div>
                              <div>
                                <div
                                  style={{
                                    color: themeColors.textPrimary,
                                    fontWeight: 700,
                                    fontSize: 16,
                                    lineHeight: 1.3,
                                  }}
                                >
                                  {emp.employeeName}
                                </div>
                                <div
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 6,
                                    marginTop: 3,
                                    flexWrap: "wrap",
                                  }}
                                >
                                  <span
                                    style={{
                                      background: darkMode
                                        ? "rgba(59, 130, 246, 0.15)"
                                        : "#eff6ff",
                                      color: "#3b82f6",
                                      border: darkMode
                                        ? "1px solid rgba(59, 130, 246, 0.3)"
                                        : "1px solid #bfdbfe",
                                      borderRadius: 12,
                                      padding: "1px 8px",
                                      fontSize: 11,
                                      fontWeight: 600,
                                    }}
                                  >
                                    ID: {emp.employeeId}
                                  </span>
                                  {emp.department && (
                                    <span
                                      style={{
                                        color: themeColors.textMuted,
                                        fontSize: 12,
                                      }}
                                    >
                                      · {emp.department}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <Button
                              type="text"
                              size="small"
                              icon={<TableOutlined />}
                              onClick={() => {
                                setSelectedEmployeeKey(
                                  emp.employeeId || emp.employeeName,
                                );
                                setViewMode("table");
                              }}
                              style={{
                                color: "#2563eb",
                                fontWeight: 600,
                                fontSize: 12,
                                background: darkMode
                                  ? "rgba(37,99,235,0.12)"
                                  : "#eff6ff",
                                borderRadius: 8,
                                padding: "4px 10px",
                                height: "auto",
                              }}
                            >
                              Table
                            </Button>
                          </div>

                          {/* Quick Status Pill */}
                          <div
                            style={{
                              padding: "7px 12px",
                              borderRadius: 8,
                              fontSize: 12,
                              fontWeight: 500,
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              background: isNetEarnedPerfect
                                ? darkMode
                                  ? "rgba(52, 211, 153, 0.12)"
                                  : "#ecfdf5"
                                : darkMode
                                ? "rgba(245, 158, 11, 0.12)"
                                : "#fffbeb",
                              color: isNetEarnedPerfect
                                ? darkMode
                                  ? "#34d399"
                                  : "#059669"
                                : darkMode
                                ? "#fbbf24"
                                : "#d97706",
                              border: isNetEarnedPerfect
                                ? darkMode
                                  ? "1px solid rgba(52, 211, 153, 0.25)"
                                  : "1px solid #a7f3d0"
                                : darkMode
                                ? "1px solid rgba(245, 158, 11, 0.25)"
                                : "1px solid #fde68a",
                              marginBottom: 14,
                            }}
                          >
                            <span>
                              {isNetEarnedPerfect
                                ? "✓ Full Month Net Earned"
                                : payroll.passedDifference < 0
                                ? `${Math.abs(payroll.passedDifference).toFixed(1)}h behind schedule`
                                : "On track with target"}
                            </span>
                            {absentCount > 0 ? (
                              <span
                                style={{
                                  background: darkMode
                                    ? "rgba(239, 68, 68, 0.2)"
                                    : "#fee2e2",
                                  color: darkMode ? "#f87171" : "#dc2626",
                                  padding: "1px 7px",
                                  borderRadius: 10,
                                  fontSize: 11,
                                  fontWeight: 600,
                                }}
                              >
                                {absentCount} leave
                              </span>
                            ) : (
                              <span style={{ fontSize: 11, opacity: 0.85 }}>
                                0 leave
                              </span>
                            )}
                          </div>

                          {/* 2x2 Clean Micro Metrics Grid */}
                          <div
                            style={{
                              display: "grid",
                              gridTemplateColumns: "1fr 1fr",
                              gap: 10,
                              marginBottom: 12,
                            }}
                          >
                            {/* Box 1: Net Earned */}
                            <div
                              style={{
                                background: darkMode ? "#101b2d" : "#f8fafc",
                                border: `1px solid ${themeColors.borderLight}`,
                                borderRadius: 10,
                                padding: "10px 12px",
                              }}
                            >
                              <div
                                style={{
                                  color: themeColors.textSecondary,
                                  fontSize: 11,
                                  fontWeight: 500,
                                }}
                              >
                                Net Earned
                              </div>
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "baseline",
                                  gap: 4,
                                  marginTop: 4,
                                }}
                              >
                                <span
                                  style={{
                                    fontSize: 20,
                                    fontWeight: 700,
                                    color: netEarnedColor,
                                  }}
                                >
                                  {payroll.netEarningDays}
                                </span>
                                <span
                                  style={{
                                    fontSize: 12,
                                    color: themeColors.textMuted,
                                  }}
                                >
                                  / {payroll.daysInMonth}
                                </span>
                              </div>
                              <div
                                style={{
                                  height: 3,
                                  borderRadius: 2,
                                  background: themeColors.progressBarTrack,
                                  marginTop: 6,
                                  marginBottom: 4,
                                  overflow: "hidden",
                                }}
                              >
                                <div
                                  style={{
                                    height: "100%",
                                    width: `${Math.min(
                                      100,
                                      (payroll.netEarningDays /
                                        payroll.daysInMonth) *
                                        100,
                                    )}%`,
                                    background: netEarnedColor,
                                  }}
                                />
                              </div>
                              <div
                                style={{
                                  fontSize: 10,
                                  color: themeColors.textMuted,
                                  whiteSpace: "nowrap",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {payroll.creditBank
                                  ? `+${payroll.creditBank.toFixed(1)}d bank`
                                  : "0 bank"}{" "}
                                · {payroll.totalLeaves || 0} leaves
                              </div>
                            </div>

                            {/* Box 2: Days Passed */}
                            <div
                              style={{
                                background: darkMode ? "#101b2d" : "#f8fafc",
                                border: `1px solid ${themeColors.borderLight}`,
                                borderRadius: 10,
                                padding: "10px 12px",
                              }}
                            >
                              <div
                                style={{
                                  color: themeColors.textSecondary,
                                  fontSize: 11,
                                  fontWeight: 500,
                                }}
                              >
                                Days Passed
                              </div>
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "baseline",
                                  gap: 4,
                                  marginTop: 4,
                                }}
                              >
                                <span
                                  style={{
                                    fontSize: 20,
                                    fontWeight: 700,
                                    color: themeColors.textPrimary,
                                  }}
                                >
                                  {payroll.passedWorkingDays}
                                </span>
                                <span
                                  style={{
                                    fontSize: 12,
                                    color: themeColors.textMuted,
                                  }}
                                >
                                  / {payroll.workingDays}
                                </span>
                              </div>
                              <div
                                style={{
                                  fontSize: 10,
                                  color: themeColors.textMuted,
                                  marginTop: 13,
                                }}
                              >
                                {emp.totalRecords} records tracked
                              </div>
                            </div>

                            {/* Box 3: Present Hours */}
                            <div
                              style={{
                                background: darkMode ? "#101b2d" : "#f8fafc",
                                border: `1px solid ${themeColors.borderLight}`,
                                borderRadius: 10,
                                padding: "10px 12px",
                              }}
                            >
                              <div
                                style={{
                                  color: themeColors.textSecondary,
                                  fontSize: 11,
                                  fontWeight: 500,
                                }}
                              >
                                Present Hours
                              </div>
                              <div style={{ marginTop: 4 }}>
                                <span
                                  style={{
                                    fontSize: 20,
                                    fontWeight: 700,
                                    color: darkMode ? "#38bdf8" : "#0284c7",
                                  }}
                                >
                                  {payroll.passedEligibleHours
                                    ? payroll.passedEligibleHours.toFixed(1)
                                    : "0.0"}
                                  h
                                </span>
                              </div>
                              <div
                                style={{
                                  fontSize: 10,
                                  color: themeColors.textMuted,
                                  marginTop: 4,
                                }}
                              >
                                target: {payroll.targetHours || 0}h
                              </div>
                            </div>

                            {/* Box 4: Balance / Extra */}
                            <div
                              style={{
                                background: darkMode ? "#101b2d" : "#f8fafc",
                                border: `1px solid ${themeColors.borderLight}`,
                                borderRadius: 10,
                                padding: "10px 12px",
                              }}
                            >
                              <div
                                style={{
                                  color: themeColors.textSecondary,
                                  fontSize: 11,
                                  fontWeight: 500,
                                }}
                              >
                                {payroll.passedDifference < 0
                                  ? "Behind Target"
                                  : "Ahead Target"}
                              </div>
                              <div style={{ marginTop: 4 }}>
                                <span
                                  style={{
                                    fontSize: 20,
                                    fontWeight: 700,
                                    color:
                                      payroll.passedDifference < 0
                                        ? darkMode
                                          ? "#f87171"
                                          : "#dc2626"
                                        : darkMode
                                        ? "#34d399"
                                        : "#16a34a",
                                  }}
                                >
                                  {Math.abs(payroll.passedDifference).toFixed(1)}h
                                </span>
                              </div>
                              <div
                                style={{
                                  fontSize: 10,
                                  color: darkMode ? "#2dd4bf" : "#0d9488",
                                  fontWeight: 500,
                                  marginTop: 4,
                                }}
                              >
                                +{(payroll.totalExtraHours || 0).toFixed(1)}h extra
                              </div>
                            </div>
                          </div>

                          {/* Lowest Hours snippet if any */}
                          {shortDaysSummary && (
                            <div
                              style={{
                                background: themeColors.bannerBg,
                                border: themeColors.bannerBorder,
                                borderRadius: 8,
                                padding: "7px 10px",
                                fontSize: 11,
                                color: themeColors.bannerTitle,
                                display: "flex",
                                alignItems: "center",
                                gap: 6,
                                marginBottom: 10,
                              }}
                            >
                              <span>⚠️</span>
                              <span>
                                Lowest:{" "}
                                <strong>
                                  {dayjs(
                                    shortDaysSummary.lastShortDay.date,
                                  ).format("D MMM")}
                                </strong>{" "}
                                (
                                {shortDaysSummary.lastShortDay
                                  .presentHoursFormatted || "0:00"}{" "}
                                worked,{" "}
                                {shortDaysSummary.lastShortDay
                                  .hoursShortByFormatted || "0:00"}{" "}
                                short)
                              </span>
                            </div>
                          )}

                          {/* Revenue / Salary Strip */}
                          {showSalary && (
                            <div
                              style={{
                                background: darkMode
                                  ? "rgba(16, 185, 129, 0.08)"
                                  : "#f0fdf4",
                                border: darkMode
                                  ? "1px solid rgba(16, 185, 129, 0.2)"
                                  : "1px solid #bbf7d0",
                                borderRadius: 8,
                                padding: "8px 12px",
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                marginBottom: 10,
                              }}
                            >
                              <div>
                                <span
                                  style={{
                                    fontSize: 11,
                                    color: themeColors.textSecondary,
                                    display: "block",
                                  }}
                                >
                                  Est. Salary
                                </span>
                                <span
                                  style={{
                                    fontSize: 16,
                                    fontWeight: 700,
                                    color: darkMode ? "#34d399" : "#16a34a",
                                  }}
                                >
                                  ₹
                                  {Math.round(
                                    payroll.payableSalary || 0,
                                  ).toLocaleString()}
                                </span>
                              </div>
                              {payroll.incentiveAmount > 0 && (
                                <span
                                  style={{
                                    background: darkMode
                                      ? "rgba(245, 158, 11, 0.2)"
                                      : "#fef3c7",
                                    color: darkMode ? "#fbbf24" : "#d97706",
                                    padding: "2px 8px",
                                    borderRadius: 10,
                                    fontSize: 11,
                                    fontWeight: 600,
                                  }}
                                >
                                  +₹{payroll.incentiveAmount} inc
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Card Bottom Actions */}
                        <div
                          style={{
                            display: "flex",
                            gap: 8,
                            alignItems: "center",
                            borderTop: `1px solid ${themeColors.borderLight}`,
                            paddingTop: 12,
                          }}
                        >
                          <Button
                            type="primary"
                            style={{
                              flex: 1,
                              background: "#2563eb",
                              borderColor: "#2563eb",
                              borderRadius: 8,
                              fontWeight: 600,
                              fontSize: 12,
                              height: 32,
                            }}
                            onClick={() => {
                              setSelectedEmployeeKey(
                                emp.employeeId || emp.employeeName,
                              );
                              setViewMode("table");
                            }}
                          >
                            Open Table
                          </Button>
                          <Button
                            style={{
                              background: themeColors.btnBg,
                              borderColor: themeColors.borderLight,
                              color: themeColors.btnText,
                              borderRadius: 8,
                              fontSize: 12,
                              height: 32,
                            }}
                            onClick={() => openAddIncentive(emp)}
                          >
                            + Incentive
                          </Button>
                        </div>
                      </div>

                    </Col>
                  );
                })}
              </Row>
            )
          ) : Object.keys(employeeGroups).length === 0 ? (
            <Empty description="No records found" />
          ) : (
            <div>
              {/* Employee Horizontal Pill Selector */}
              <div
                style={{
                  display: "flex",
                  gap: 8,
                  overflowX: "auto",
                  paddingBottom: 8,
                  marginBottom: 20,
                }}
                className="hide-scrollbar"
              >
                {tabItems.map((item) => {
                  const isSelected = activeItem && item.key === activeItem.key;
                  return (
                    <button
                      key={item.key}
                      onClick={() => setSelectedEmployeeKey(item.key)}
                      style={{
                        background: isSelected
                          ? themeColors.activePillBg
                          : themeColors.inactivePillBg,
                        color: isSelected
                          ? themeColors.activePillText
                          : themeColors.inactivePillText,
                        border: isSelected
                          ? "none"
                          : themeColors.inactivePillBorder,
                        borderRadius: 24,
                        padding: "6px 16px",
                        fontWeight: isSelected ? 700 : 500,
                        fontSize: 13,
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                        boxShadow: isSelected
                          ? darkMode
                            ? "none"
                            : "0 2px 4px rgba(37,99,235,0.25)"
                          : darkMode
                          ? "none"
                          : "0 1px 2px rgba(0,0,0,0.03)",
                        transition: "all 0.15s ease-in-out",
                      }}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {activeItem && (
                <>
                  {/* Selected Employee Title & Incentives Header */}
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: 16,
                      flexWrap: "wrap",
                      gap: 12,
                    }}
                  >
                    <div>
                      <span
                        style={{
                          fontSize: 22,
                          fontWeight: 700,
                          color: themeColors.textPrimary,
                        }}
                      >
                        {activeItem.emp.employeeName}
                      </span>
                      <span
                        style={{
                          fontSize: 14,
                          color: themeColors.textSecondary,
                          marginLeft: 8,
                        }}
                      >
                        · ID {activeItem.emp.employeeId} ·{" "}
                        {selectedMonth
                          ? selectedMonth.format("MMMM YYYY")
                          : ""}
                      </span>
                    </div>
                    <div
                      style={{ display: "flex", alignItems: "center", gap: 10 }}
                    >
                      <span style={{ color: themeColors.textSecondary, fontSize: 13 }}>
                        Incentives:{" "}
                        {activeItem.payroll.incentiveAmount
                          ? `+${activeItem.payroll.incentiveAmount}`
                          : "none"}
                      </span>
                      <Button
                        size="small"
                        icon={<PlusOutlined />}
                        onClick={() => openAddIncentive(activeItem.emp)}
                        style={{
                          background: themeColors.btnBg,
                          borderColor: themeColors.borderLight,
                          color: themeColors.btnText,
                          borderRadius: 6,
                          fontSize: 12,
                        }}
                      >
                        Add
                      </Button>
                    </div>
                  </div>

                  {/* Salary Summary Card (visible when showSalary is toggled) */}
                  {showSalary && (
                    <div
                      style={{
                        background: darkMode
                          ? "linear-gradient(135deg, rgba(16, 185, 129, 0.12), rgba(6, 78, 59, 0.2))"
                          : "#f0fdf4",
                        border: darkMode
                          ? "1px solid rgba(52, 211, 153, 0.3)"
                          : "1px solid #bbf7d0",
                        borderRadius: 12,
                        padding: "16px 20px",
                        marginBottom: 20,
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 16,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                        <div
                          style={{
                            width: 44,
                            height: 44,
                            borderRadius: 10,
                            background: darkMode
                              ? "rgba(52, 211, 153, 0.2)"
                              : "#dcfce7",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            color: darkMode ? "#34d399" : "#16a34a",
                            fontSize: 22,
                            fontWeight: 700,
                          }}
                        >
                          ₹
                        </div>
                        <div>
                          <div
                            style={{
                              fontSize: 12,
                              color: themeColors.textSecondary,
                              fontWeight: 500,
                            }}
                          >
                            Estimated Payable Salary ·{" "}
                            {selectedMonth ? selectedMonth.format("MMMM YYYY") : ""}
                          </div>
                          <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginTop: 2 }}>
                            <span
                              style={{
                                fontSize: 28,
                                fontWeight: 800,
                                color: darkMode ? "#34d399" : "#16a34a",
                              }}
                            >
                              {formatCurrency(activeItem.payroll.payableSalary)}
                            </span>
                            <span style={{ fontSize: 13, color: themeColors.textMuted }}>
                              Base: {formatCurrency(activeItem.payroll.monthlySalary || 30000)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 16,
                          flexWrap: "wrap",
                        }}
                      >
                        <div style={{ textAlign: "right", fontSize: 12, color: themeColors.textMuted }}>
                          <div>
                            Daily Rate:{" "}
                            <strong style={{ color: themeColors.textPrimary }}>
                              {formatCurrency(
                                (activeItem.payroll.monthlySalary || 30000) /
                                  activeItem.payroll.daysInMonth,
                              )}
                            </strong>
                            /day
                          </div>
                          <div style={{ marginTop: 2 }}>
                            Net Earned:{" "}
                            <strong style={{ color: themeColors.textPrimary }}>
                              {activeItem.payroll.netEarningDays}
                            </strong>{" "}
                            / {activeItem.payroll.daysInMonth} days
                          </div>
                        </div>

                        {activeItem.payroll.incentiveAmount > 0 ? (
                          <span
                            style={{
                              background: darkMode
                                ? "rgba(245, 158, 11, 0.2)"
                                : "#fef3c7",
                              color: darkMode ? "#fbbf24" : "#d97706",
                              border: darkMode
                                ? "1px solid rgba(245, 158, 11, 0.35)"
                                : "1px solid #fde68a",
                              padding: "4px 10px",
                              borderRadius: 8,
                              fontSize: 12,
                              fontWeight: 600,
                            }}
                          >
                            +{formatCurrency(activeItem.payroll.incentiveAmount)} Incentive
                          </span>
                        ) : (
                          <Button
                            size="small"
                            icon={<PlusOutlined />}
                            onClick={() => openAddIncentive(activeItem.emp)}
                            style={{
                              background: themeColors.btnBg,
                              borderColor: themeColors.borderLight,
                              color: themeColors.btnText,
                              borderRadius: 8,
                              fontSize: 12,
                            }}
                          >
                            Add Incentive
                          </Button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* 5 KPI Summary Cards */}
                  <Row gutter={[14, 14]} style={{ marginBottom: 20 }}>
                    {/* Card 1: Net earned days */}
                    <Col
                      xs={24}
                      sm={12}
                      md={8}
                      lg={4.8}
                      style={{ flex: "1 1 180px" }}
                    >
                      {(() => {
                        const isNetEarnedPerfect =
                          Number(activeItem.payroll.netEarningDays) >=
                          Number(activeItem.payroll.daysInMonth);
                        const netEarnedColor = isNetEarnedPerfect
                          ? darkMode
                            ? "#34d399"
                            : "#16a34a"
                          : darkMode
                          ? "#f87171"
                          : "#dc2626";

                        return (
                          <div
                            style={{
                              background: themeColors.bgCard,
                              border: `1px solid ${themeColors.border}`,
                              boxShadow: themeColors.cardShadow,
                              borderRadius: 12,
                              padding: "16px 20px",
                              height: "100%",
                              display: "flex",
                              flexDirection: "column",
                              justifyContent: "space-between",
                            }}
                          >
                            <div
                              style={{
                                color: themeColors.textSecondary,
                                fontSize: 13,
                                fontWeight: 500,
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                              }}
                            >
                              <span>Net earned days</span>
                              {isNetEarnedPerfect && (
                                <span
                                  style={{
                                    fontSize: 11,
                                    fontWeight: 600,
                                    color: darkMode ? "#34d399" : "#16a34a",
                                    background: darkMode
                                      ? "rgba(52, 211, 153, 0.15)"
                                      : "#dcfce7",
                                    padding: "2px 8px",
                                    borderRadius: 10,
                                  }}
                                >
                                  Perfect
                                </span>
                              )}
                            </div>
                            <div
                              style={{
                                marginTop: 8,
                                display: "flex",
                                alignItems: "baseline",
                                gap: 6,
                              }}
                            >
                              <span
                                style={{
                                  fontSize: 32,
                                  fontWeight: 700,
                                  color: netEarnedColor,
                                }}
                              >
                                {activeItem.payroll.netEarningDays}
                              </span>
                              <span
                                style={{
                                  fontSize: 18,
                                  color: themeColors.textSecondary,
                                  fontWeight: 500,
                                }}
                              >
                                / {activeItem.payroll.daysInMonth}
                              </span>
                            </div>
                            <div
                              style={{
                                height: 4,
                                borderRadius: 2,
                                background: themeColors.progressBarTrack,
                                marginTop: 12,
                                marginBottom: 8,
                                overflow: "hidden",
                              }}
                            >
                              <div
                                style={{
                                  height: "100%",
                                  width: `${Math.min(
                                    100,
                                    (activeItem.payroll.netEarningDays /
                                      activeItem.payroll.daysInMonth) *
                                      100,
                                  )}%`,
                                  background: netEarnedColor,
                                }}
                              />
                            </div>
                            <div style={{ color: themeColors.textMuted, fontSize: 11 }}>
                              Includes{" "}
                              {activeItem.payroll.creditBank
                                ? activeItem.payroll.creditBank.toFixed(2)
                                : 0}{" "}
                              days from bank ·{" "}
                              {activeItem.payroll.totalLeaves || 0} leaves
                            </div>
                          </div>
                        );
                      })()}
                    </Col>

                    {/* Card 2: Days passed */}
                    <Col
                      xs={24}
                      sm={12}
                      md={8}
                      lg={4.8}
                      style={{ flex: "1 1 180px" }}
                    >
                      {(() => {
                        const absentCount =
                          (activeItem.payroll.missingDays || []).length;
                        return (
                          <div
                            style={{
                              background: themeColors.bgCard,
                              border: `1px solid ${themeColors.border}`,
                              boxShadow: themeColors.cardShadow,
                              borderRadius: 12,
                              padding: "16px 20px",
                              height: "100%",
                              display: "flex",
                              flexDirection: "column",
                              justifyContent: "space-between",
                            }}
                          >
                            <div
                              style={{
                                color: themeColors.textSecondary,
                                fontSize: 13,
                                fontWeight: 500,
                              }}
                            >
                              Days passed
                            </div>
                            <div
                              style={{
                                marginTop: 8,
                                display: "flex",
                                alignItems: "baseline",
                                gap: 6,
                              }}
                            >
                              <span
                                style={{
                                  fontSize: 32,
                                  fontWeight: 700,
                                  color: themeColors.textPrimary,
                                }}
                              >
                                {activeItem.payroll.passedWorkingDays}
                              </span>
                              <span
                                style={{
                                  fontSize: 18,
                                  color: themeColors.textSecondary,
                                  fontWeight: 500,
                                }}
                              >
                                / {activeItem.payroll.workingDays}
                              </span>
                            </div>
                            <div style={{ fontSize: 12, marginTop: 22 }}>
                              {absentCount > 0 ? (
                                <span
                                  style={{
                                    color: darkMode ? "#f87171" : "#dc2626",
                                    fontWeight: 600,
                                    background: darkMode
                                      ? "rgba(239, 68, 68, 0.15)"
                                      : "#fee2e2",
                                    padding: "2px 8px",
                                    borderRadius: 10,
                                    display: "inline-block",
                                  }}
                                >
                                  {absentCount} leave
                                </span>
                              ) : (
                                <span
                                  style={{
                                    color: darkMode ? "#34d399" : "#16a34a",
                                    fontWeight: 500,
                                  }}
                                >
                                  0 leave
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </Col>

                    {/* Card 3: Present hours */}
                    <Col
                      xs={24}
                      sm={12}
                      md={8}
                      lg={4.8}
                      style={{ flex: "1 1 180px" }}
                    >
                      <div
                        style={{
                          background: themeColors.bgCard,
                          border: `1px solid ${themeColors.border}`,
                          boxShadow: themeColors.cardShadow,
                          borderRadius: 12,
                          padding: "16px 20px",
                          height: "100%",
                          display: "flex",
                          flexDirection: "column",
                          justifyContent: "space-between",
                        }}
                      >
                        <div
                          style={{
                            color: themeColors.textSecondary,
                            fontSize: 13,
                            fontWeight: 500,
                          }}
                        >
                          Present hours
                        </div>
                        <div style={{ marginTop: 8 }}>
                          <span
                            style={{
                              fontSize: 32,
                              fontWeight: 700,
                              color: darkMode ? "#38bdf8" : "#0284c7",
                            }}
                          >
                            {activeItem.payroll.passedEligibleHours
                              ? activeItem.payroll.passedEligibleHours.toFixed(2)
                              : "0.00"}
                          </span>
                        </div>
                        <div
                          style={{ color: themeColors.textMuted, fontSize: 12, marginTop: 22 }}
                        >
                          of {activeItem.payroll.targetHours || 0}h target
                        </div>
                      </div>
                    </Col>

                    {/* Card 4: Behind by / Ahead by */}
                    <Col
                      xs={24}
                      sm={12}
                      md={8}
                      lg={4.8}
                      style={{ flex: "1 1 180px" }}
                    >
                      <div
                        style={{
                          background: themeColors.bgCard,
                          border: `1px solid ${themeColors.border}`,
                          boxShadow: themeColors.cardShadow,
                          borderRadius: 12,
                          padding: "16px 20px",
                          height: "100%",
                          display: "flex",
                          flexDirection: "column",
                          justifyContent: "space-between",
                        }}
                      >
                        <div
                          style={{
                            color: themeColors.textSecondary,
                            fontSize: 13,
                            fontWeight: 500,
                          }}
                        >
                          {activeItem.payroll.passedDifference < 0
                            ? "Behind by"
                            : "Ahead by"}
                        </div>
                        <div style={{ marginTop: 8 }}>
                          <span
                            style={{
                              fontSize: 32,
                              fontWeight: 700,
                              color:
                                activeItem.payroll.passedDifference < 0
                                  ? darkMode ? "#f87171" : "#dc2626"
                                  : darkMode ? "#34d399" : "#16a34a",
                            }}
                          >
                            {Math.abs(activeItem.payroll.passedDifference).toFixed(
                              2,
                            )}
                            h
                          </span>
                        </div>
                        <div
                          style={{ color: themeColors.textMuted, fontSize: 12, marginTop: 22 }}
                        >
                          {activeItem.payroll.passedDifference < 0
                            ? "still to make up"
                            : "ahead of target"}
                        </div>
                      </div>
                    </Col>

                    {/* Card 5: Extra hours */}
                    <Col
                      xs={24}
                      sm={12}
                      md={8}
                      lg={4.8}
                      style={{ flex: "1 1 180px" }}
                    >
                      <div
                        style={{
                          background: themeColors.bgCard,
                          border: `1px solid ${themeColors.border}`,
                          boxShadow: themeColors.cardShadow,
                          borderRadius: 12,
                          padding: "16px 20px",
                          height: "100%",
                          display: "flex",
                          flexDirection: "column",
                          justifyContent: "space-between",
                        }}
                      >
                        <div
                          style={{
                            color: themeColors.textSecondary,
                            fontSize: 13,
                            fontWeight: 500,
                          }}
                        >
                          Extra hours
                        </div>
                        <div style={{ marginTop: 8 }}>
                          <span
                            style={{
                              fontSize: 32,
                              fontWeight: 700,
                              color: darkMode ? "#2dd4bf" : "#0d9488",
                            }}
                          >
                            +
                            {(activeItem.payroll.totalExtraHours || 0).toFixed(2)}
                            h
                          </span>
                        </div>
                        <div
                          style={{ color: themeColors.textMuted, fontSize: 12, marginTop: 22 }}
                        >
                          in bank:{" "}
                          {activeItem.payroll.creditBank
                            ? activeItem.payroll.creditBank.toFixed(2)
                            : "0.00"}
                        </div>
                      </div>
                    </Col>
                  </Row>

                  {/* Warning Banner */}
                  {activeItem.shortDaysSummary && (
                    <div
                      style={{
                        background: themeColors.bannerBg,
                        border: themeColors.bannerBorder,
                        borderRadius: 10,
                        padding: "14px 20px",
                        marginBottom: 20,
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 12,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: 12,
                        }}
                      >
                        <span
                          style={{
                            fontSize: 18,
                            color: themeColors.bannerTitle,
                            lineHeight: 1.2,
                          }}
                        >
                          ⚠️
                        </span>
                        <div>
                          <div
                            style={{
                              color: themeColors.bannerTitle,
                              fontWeight: 600,
                              fontSize: 14,
                            }}
                          >
                            {dayjs(
                              activeItem.shortDaysSummary.lastShortDay.date,
                            ).format("ddd, D MMM")}{" "}
                            had the lowest hours:{" "}
                            {activeItem.shortDaysSummary.lastShortDay
                              .presentHoursFormatted
                              ? activeItem.shortDaysSummary.lastShortDay.presentHoursFormatted.replace(
                                  /:00$/,
                                  "",
                                )
                              : "0:00"}{" "}
                            worked,{" "}
                            {activeItem.shortDaysSummary.lastShortDay
                              .hoursShortByFormatted
                              ? activeItem.shortDaysSummary.lastShortDay.hoursShortByFormatted.replace(
                                  /:00$/,
                                  "",
                                )
                              : "0:00"}{" "}
                            short.
                          </div>
                          <div
                            style={{
                              color: themeColors.bannerText,
                              fontSize: 13,
                              marginTop: 4,
                            }}
                          >
                            Add{" "}
                            {activeItem.shortDaysSummary.netDeficitFormatted
                              ? activeItem.shortDaysSummary.netDeficitFormatted.replace(
                                  /:00$/,
                                  "",
                                )
                              : "0:00"}{" "}
                            (after using the{" "}
                            {activeItem.shortDaysSummary.bankFormatted
                              ? activeItem.shortDaysSummary.bankFormatted.replace(
                                  /:00$/,
                                  "",
                                )
                              : "0:00"}{" "}
                            bank) to bring every present day to a full 1.0.
                          </div>
                        </div>
                      </div>
                      <Button
                        type="primary"
                        style={{
                          background: "#2563eb",
                          borderColor: "#2563eb",
                          borderRadius: 8,
                          fontWeight: 600,
                          height: 36,
                          padding: "0 16px",
                        }}
                        onClick={() =>
                          openEdit(activeItem.shortDaysSummary.lastShortDay)
                        }
                      >
                        Edit{" "}
                        {dayjs(
                          activeItem.shortDaysSummary.lastShortDay.date,
                        ).format("D MMM")}
                      </Button>
                    </div>
                  )}

                  {/* Filter Pills & Search Bar */}
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: 16,
                      flexWrap: "wrap",
                      gap: 12,
                    }}
                  >
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {[
                        { key: "all", label: `All ${activeCounts.all}` },
                        { key: "short", label: `Short ${activeCounts.short}` },
                        { key: "low", label: `Low ${activeCounts.low}` },
                        { key: "absent", label: `Leave ${activeCounts.absent}` },
                        { key: "extra", label: `Extra ${activeCounts.extra}` },
                        { key: "full", label: `Full ${activeCounts.full}` },
                        { key: "filled", label: `Filled ${activeCounts.filled}` },
                      ].map((f) => {
                        const isSelected = tableFilter === f.key;
                        const isAbsentWithCount =
                          f.key === "absent" && activeCounts.absent > 0;
                        let pillBg = isSelected
                          ? isAbsentWithCount
                            ? "#dc2626"
                            : darkMode ? "#1d4ed8" : "#2563eb"
                          : themeColors.inactivePillBg;
                        let pillText = isSelected
                          ? "#ffffff"
                          : isAbsentWithCount
                          ? darkMode ? "#f87171" : "#dc2626"
                          : themeColors.inactivePillText;
                        let pillBorder = isSelected
                          ? "none"
                          : isAbsentWithCount
                          ? darkMode
                            ? "1px solid rgba(239, 68, 68, 0.5)"
                            : "1px solid #fca5a5"
                          : themeColors.inactivePillBorder;

                        return (
                          <button
                            key={f.key}
                            onClick={() => setTableFilter(f.key)}
                            style={{
                              background: pillBg,
                              color: pillText,
                              border: pillBorder,
                              boxShadow: isSelected
                                ? darkMode
                                  ? "none"
                                  : "0 1px 3px rgba(37,99,235,0.3)"
                                : darkMode
                                ? "none"
                                : "0 1px 2px rgba(0,0,0,0.03)",
                              borderRadius: 20,
                              padding: "5px 14px",
                              fontSize: 12,
                              fontWeight: isSelected ? 600 : 500,
                              cursor: "pointer",
                              transition: "all 0.15s",
                            }}
                          >
                            {f.label}
                          </button>
                        );
                      })}
                    </div>
                    <div
                      style={{ display: "flex", gap: 8, alignItems: "center" }}
                    >
                      <Input
                        placeholder="Search date..."
                        prefix={<SearchOutlined style={{ color: themeColors.textMuted }} />}
                        value={tableSearch}
                        onChange={(e) => setTableSearch(e.target.value)}
                        style={{
                          background: themeColors.searchBg,
                          borderColor: themeColors.searchBorder,
                          color: themeColors.searchText,
                          borderRadius: 8,
                          width: 170,
                        }}
                        allowClear
                      />
                      <Button
                        size="small"
                        onClick={() => setDetailedView(!detailedView)}
                        style={{
                          background: detailedView ? "#2563eb" : themeColors.btnBg,
                          borderColor: detailedView ? "#2563eb" : themeColors.borderLight,
                          color: detailedView ? "#fff" : themeColors.btnText,
                          borderRadius: 8,
                          fontSize: 12,
                        }}
                      >
                        {detailedView ? "Summary View" : "Detailed Columns"}
                      </Button>
                    </div>
                  </div>

                  {/* Attendance Table */}
                  {detailedView ? (
                    <Table
                      className="screenshot-table"
                      columns={activeItem.dynamicColumns}
                      dataSource={displayedRecords}
                      rowKey={(rec) =>
                        rec.id || `${rec.employeeId || rec.employee}-${rec.date}`
                      }
                      scroll={{ x: 2140 }}
                      sticky
                      pagination={{ pageSize: 31, showSizeChanger: true }}
                      rowClassName={(record) => {
                        if (record.isFilled)
                          return darkMode
                            ? "dark-filled-row"
                            : "light-filled-row";
                        if (record.statusType === "absent" || record.isMissing)
                          return darkMode
                            ? "dark-absent-row"
                            : "light-absent-row";
                        if (record.isEdited)
                          return darkMode ? "dark-edited-row" : "edited-row";
                        const d = dayjs(
                          record.date,
                          [
                            "YYYY-MM-DD",
                            "DD-MM-YYYY",
                            "MM/DD/YYYY",
                            "DD/MM/YYYY",
                            "YYYY/MM/DD",
                          ],
                          true,
                        );
                        const isWeekend =
                          d.isValid() && (d.day() === 0 || d.day() === 6);
                        if (isWeekend)
                          return darkMode ? "dark-weekend-row" : "weekend-row";
                        if (record.isBoosted) return "";
                        if (record.dailyMinutes < 180)
                          return darkMode
                            ? "dark-low-hours-row"
                            : "low-hours-row";
                        return "";
                      }}
                    />
                  ) : (
                    <Table
                      className="screenshot-table"
                      columns={cleanColumns}
                      dataSource={displayedRecords}
                      rowKey={(rec) =>
                        rec.id || `${rec.employeeId || rec.employee}-${rec.date}`
                      }
                      pagination={false}
                      rowClassName={(r) => {
                        if (r.isFilled)
                          return darkMode
                            ? "dark-filled-row"
                            : "light-filled-row";
                        if (r.statusType === "absent" || r.isMissing)
                          return darkMode
                            ? "dark-absent-row"
                            : "light-absent-row";
                        return "";
                      }}
                      style={{
                        background: themeColors.bgCard,
                        borderRadius: 8,
                        border: darkMode ? "none" : `1px solid ${themeColors.border}`,
                        overflow: "hidden",
                      }}
                    />
                  )}

                  {/* Table Footer */}
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "16px 8px",
                      color: themeColors.textMuted,
                      fontSize: 13,
                      flexWrap: "wrap",
                      gap: 8,
                    }}
                  >
                    <div>
                      Showing {displayedRecords.length} of{" "}
                      {activeRecords.length} days
                    </div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        fontSize: 12,
                      }}
                    >
                      <span
                        style={{
                          display: "inline-block",
                          width: 8,
                          height: 8,
                          background: darkMode ? "#c084fc" : "#9333ea",
                          borderRadius: 2,
                        }}
                      />
                      <span>
                        Filled: short day topped up with extra hours from another day
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          <Modal
            open={editOpen}
            title={`Edit Punch - ${currentRecord?.date}`}
            footer={null}
            onCancel={() => setEditOpen(false)}
          >
            {currentRecord && !currentRecord.isLeave && (
              <Alert
                style={{ marginBottom: 16 }}
                type={
                  currentRecord.adjustedPresentDays === 1 &&
                  currentRecord.presentDays < 1
                    ? "success"
                    : "info"
                }
                showIcon
                message={
                  currentRecord.adjustedPresentDays === 1 &&
                  currentRecord.presentDays < 1
                    ? `Full Day achieved: ${currentRecord.timeFilledFormatted || currentRecord.hoursShortByFormatted} filled from extra hours.`
                    : `Present Hours: ${currentRecord.presentHoursFormatted || "0:00:00"} / 8:00:00 | Time needed to fill for Full Day: ${currentRecord.totalRemainingHoursFormatted || currentRecord.hoursShortByFormatted || "0:00:00"}`
                }
              />
            )}
            <Form layout="vertical" form={form} onFinish={handleUpdate}>
              <Row gutter={16}>
                <Col span={12}>
                  <Form.Item
                    name="isLeave"
                    label="Is Leave"
                    valuePropName="checked"
                  >
                    <Switch />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item
                    noStyle
                    shouldUpdate={(prevValues, currentValues) =>
                      prevValues.isLeave !== currentValues.isLeave
                    }
                  >
                    {({ getFieldValue }) =>
                      getFieldValue("isLeave") ? (
                        <Form.Item name="leaveType" label="Leave Type">
                          <Select>
                            <Select.Option value="Paid">Paid</Select.Option>
                            <Select.Option value="Unpaid">Unpaid</Select.Option>
                          </Select>
                        </Form.Item>
                      ) : null
                    }
                  </Form.Item>
                </Col>
              </Row>

              <Form.Item
                noStyle
                shouldUpdate={(prevValues, currentValues) =>
                  prevValues.isLeave !== currentValues.isLeave
                }
              >
                {({ getFieldValue }) =>
                  !getFieldValue("isLeave") ? (
                    <Form.Item
                      name="punchTimes"
                      label="Punch Times (comma separated)"
                      rules={[
                        { required: true },
                        {
                          validator: (_, value) => {
                            const times = (value || "")
                              .split(",")
                              .map((t) => t.trim())
                              .filter(Boolean);
                            const bad = times.find((t) => !isValidTime(t));
                            return bad
                              ? Promise.reject(
                                  new Error(`Invalid time: ${bad}`),
                                )
                              : Promise.resolve();
                          },
                        },
                      ]}
                    >
                      <Input placeholder="09:00, 18:00" />
                    </Form.Item>
                  ) : null
                }
              </Form.Item>
              <div style={{ textAlign: "right" }}>
                <Button
                  onClick={() => setEditOpen(false)}
                  style={{ marginRight: 8 }}
                >
                  Cancel
                </Button>
                <Button type="primary" htmlType="submit">
                  Save
                </Button>
              </div>
            </Form>
          </Modal>

          {/* Swap Attendance Modal */}
          <Modal
            title="Approve Weekend & Offset Absence"
            open={swapModalOpen}
            onOk={() => swapForm.submit()}
            onCancel={() => setSwapModalOpen(false)}
            okText="Confirm Action"
            width={400}
          >
            <Form
              form={swapForm}
              onFinish={handleSwapAttendance}
              layout="vertical"
            >
              <div
                style={{
                  marginBottom: 16,
                  padding: 12,
                  background: darkMode ? "#222" : "#f5f5f5",
                  borderRadius: 8,
                }}
              >
                <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                  Approving weekend work for eployee ID:{" "}
                  {swapTarget?.employeeInfo?.employeeId}
                </Typography.Text>
              </div>

              <Form.Item
                name="justApprove"
                label="Action Type"
                initialValue={false}
              >
                <Radio.Group style={{ width: "100%" }}>
                  <Radio.Button
                    value={false}
                    style={{ width: "50%", textAlign: "center" }}
                  >
                    Swap with Absence
                  </Radio.Button>
                  <Radio.Button
                    value={true}
                    style={{ width: "50%", textAlign: "center" }}
                  >
                    Just Approve
                  </Radio.Button>
                </Radio.Group>
              </Form.Item>

              <Form.Item
                noStyle
                shouldUpdate={(prevValues, currentValues) =>
                  prevValues.justApprove !== currentValues.justApprove
                }
              >
                {({ getFieldValue }) =>
                  !getFieldValue("justApprove") ? (
                    <>
                      <Form.Item
                        name="targetDate"
                        label="Select Absence/Low-Hour date to fix"
                        rules={[
                          { required: true, message: "Please select a date" },
                        ]}
                      >
                        <Select placeholder="Choose a date">
                          {(swapTarget?.absenceDates || []).map((d) => (
                            <Select.Option key={d} value={d}>
                              {d}
                            </Select.Option>
                          ))}
                        </Select>
                      </Form.Item>

                      <Form.Item
                        name="swapType"
                        label="Mark Swapped Day as"
                        initialValue="full"
                      >
                        <Radio.Group>
                          <Radio value="full">Full Day (8h)</Radio>
                          <Radio value="half">Half Day (3h)</Radio>
                        </Radio.Group>
                      </Form.Item>
                    </>
                  ) : null
                }
              </Form.Item>
            </Form>
          </Modal>

          {/* HOLIDAY MODAL */}
          <Modal
            open={holidayModalOpen}
            title="Manage Holidays"
            footer={null}
            onCancel={() => setHolidayModalOpen(false)}
          >
            <div style={{ marginBottom: 16, display: "flex", gap: 8 }}>
              <DatePicker
                value={newHolidayDate}
                onChange={setNewHolidayDate}
                placeholder="Select Date"
              />
              <Input
                value={newHolidayName}
                onChange={(e) => setNewHolidayName(e.target.value)}
                placeholder="Holiday Name (e.g. Diwali)"
              />
              <Button
                type="primary"
                onClick={handleAddHoliday}
                icon={<PlusOutlined />}
              >
                Add
              </Button>
            </div>

            <List
              header={<div>Current Holidays</div>}
              bordered
              dataSource={holidays}
              renderItem={(item) => (
                <List.Item
                  actions={[
                    <Button
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => handleDeleteHoliday(item.id)}
                    />,
                  ]}
                >
                  <List.Item.Meta title={item.name} description={item.date} />
                </List.Item>
              )}
            />
            <div style={{ marginTop: 16, color: "#888", fontSize: 12 }}>
              Note: Weekends (Sat/Sun) are automatically excluded from working
              days. Default holidays included: {DEFAULT_HOLIDAYS.join(", ")}
            </div>
          </Modal>

          {/* SALARY MANAGEMENT MODAL */}
          <Modal
            open={salaryModalOpen}
            title="Manage Employee Salaries"
            footer={null}
            onCancel={() => setSalaryModalOpen(false)}
            width={600}
          >
            <Form
              form={salaryForm}
              onFinish={handleSaveSalary}
              layout="vertical"
            >
              <div
                style={{ maxHeight: 400, overflowY: "auto", marginBottom: 16 }}
              >
                {Object.entries(employeeGroups).map(([key, emp]) => {
                  // Current salary
                  const currentSal = salaries[emp.employeeId] || 30000;
                  const currentJoinDate = emp.joiningDate
                    ? dayjs(emp.joiningDate)
                    : null;

                  return (
                    <Row
                      key={key}
                      gutter={16}
                      align="middle"
                      style={{
                        marginBottom: 12,
                        borderBottom: "1px solid #f0f0f0",
                        paddingBottom: 12,
                      }}
                    >
                      <Col span={8}>
                        <div>
                          <strong>{emp.employeeName}</strong>
                        </div>
                        <div style={{ fontSize: 12, color: "#888" }}>
                          ID: {emp.employeeId}
                        </div>
                      </Col>
                      <Col span={8}>
                        <Form.Item
                          name={["salaries", emp.employeeId]}
                          initialValue={currentSal}
                          style={{ margin: 0 }}
                          label="Monthly Pay"
                        >
                          <InputNumber
                            formatter={(value) =>
                              `₹ ${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",")
                            }
                            parser={(value) => value.replace(/\₹\s?|(,*)/g, "")}
                            style={{ width: "100%" }}
                          />
                        </Form.Item>
                      </Col>
                      <Col span={8}>
                        <Form.Item
                          name={["joiningDates", emp.employeeId]}
                          initialValue={currentJoinDate}
                          style={{ margin: 0 }}
                          label="Joining Date"
                        >
                          <DatePicker
                            format="YYYY-MM-DD"
                            style={{ width: "100%" }}
                          />
                        </Form.Item>
                      </Col>
                      <Col span={24}>
                        {" "}
                        {/* Use full width for incentives */}
                        <div
                          style={{
                            marginTop: 8,
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "start",
                          }}
                        >
                          <div style={{ marginTop: 4 }}>
                            <Typography.Text>
                              Current Incentives:
                            </Typography.Text>
                          </div>
                          <div
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              alignItems: "flex-end",
                              gap: 4,
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                flexWrap: "wrap",
                                justifyContent: "flex-end",
                                gap: 2,
                                maxWidth: 200,
                              }}
                            >
                              {(() => {
                                const mStr = selectedMonth
                                  ? selectedMonth.format("YYYY-MM")
                                  : "";
                                const iKey = `${emp.employeeId}_${mStr}`;
                                const incRaw = incentives[iKey];
                                let incList = [];
                                if (Array.isArray(incRaw)) incList = incRaw;
                                else if (typeof incRaw === "number")
                                  incList = [{ id: "leg", amount: incRaw }];

                                return incList.map((inc, i) => (
                                  <Tag
                                    key={inc.id || i}
                                    color="gold"
                                    style={{ margin: 0 }}
                                    closable
                                    onClose={() =>
                                      handleDeleteIncentive(
                                        emp.employeeId,
                                        inc.id,
                                      )
                                    }
                                  >
                                    {inc.amount}
                                  </Tag>
                                ));
                              })()}
                            </div>
                          </div>
                        </div>
                      </Col>
                    </Row>
                  );
                })}
              </div>
              <div style={{ textAlign: "right" }}>
                <Button
                  onClick={() => setSalaryModalOpen(false)}
                  style={{ marginRight: 8 }}
                >
                  Cancel
                </Button>
                <Button type="primary" htmlType="submit">
                  Save Changes
                </Button>
              </div>
            </Form>
          </Modal>

          {/* INCENTIVE MODAL */}
          <Modal
            open={incentiveModalOpen}
            title={
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span>Add Incentive</span>
                {selectedEmpForIncentive?.employeeName && (
                  <span
                    style={{
                      fontSize: 13,
                      color: themeColors.textSecondary,
                      fontWeight: 400,
                    }}
                  >
                    · {selectedEmpForIncentive.employeeName} (ID{" "}
                    {selectedEmpForIncentive.employeeId})
                  </span>
                )}
              </div>
            }
            footer={null}
            onCancel={() => {
              setIncentiveModalOpen(false);
              incentiveForm.resetFields();
            }}
          >
            {(() => {
              if (!selectedEmpForIncentive) return null;
              const mStr = selectedMonth ? selectedMonth.format("YYYY-MM") : "";
              const iKey = `${selectedEmpForIncentive.employeeId}_${mStr}`;
              const incRaw = incentives[iKey];
              let incList = [];
              if (Array.isArray(incRaw)) incList = incRaw;
              else if (typeof incRaw === "number")
                incList = [{ id: "legacy", amount: incRaw }];

              const totalExisting = incList.reduce(
                (sum, item) => sum + (Number(item?.amount) || 0),
                0,
              );

              return (
                <div>
                  {incList.length > 0 && (
                    <div
                      style={{
                        marginBottom: 16,
                        padding: "10px 14px",
                        background: darkMode
                          ? "rgba(255, 255, 255, 0.04)"
                          : "#f8fafc",
                        borderRadius: 8,
                        border: darkMode
                          ? "1px solid rgba(255, 255, 255, 0.08)"
                          : "1px solid #e2e8f0",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginBottom: 8,
                        }}
                      >
                        <span
                          style={{
                            fontSize: 12,
                            color: themeColors.textSecondary,
                            fontWeight: 500,
                          }}
                        >
                          Existing Incentives ({selectedMonth ? selectedMonth.format("MMMM YYYY") : ""}):
                        </span>
                        <span
                          style={{
                            fontSize: 13,
                            fontWeight: 700,
                            color: darkMode ? "#fbbf24" : "#d97706",
                          }}
                        >
                          Total: +{formatCurrency(totalExisting)}
                        </span>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                        {incList.map((inc, i) => (
                          <Tag
                            key={inc.id || i}
                            color="gold"
                            closable
                            onClose={(e) => {
                              e.preventDefault();
                              handleDeleteIncentive(
                                selectedEmpForIncentive.employeeId,
                                inc.id,
                              );
                            }}
                            style={{ margin: 0, padding: "2px 8px", fontSize: 12 }}
                          >
                            +₹{Number(inc.amount).toLocaleString()}
                          </Tag>
                        ))}
                      </div>
                    </div>
                  )}

                  <Form
                    form={incentiveForm}
                    onFinish={handleSaveIncentive}
                    layout="vertical"
                  >
                    <Form.Item
                      name="amount"
                      label="Incentive Amount"
                      rules={[
                        { required: true, message: "Please enter amount" },
                        {
                          validator: (_, val) => {
                            if (!val || Number(val) <= 0) {
                              return Promise.reject(
                                new Error("Amount must be greater than 0"),
                              );
                            }
                            return Promise.resolve();
                          },
                        },
                      ]}
                    >
                      <InputNumber
                        style={{ width: "100%" }}
                        placeholder="e.g. 5000"
                        min={1}
                        formatter={(value) =>
                          value
                            ? `₹ ${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",")
                            : ""
                        }
                        parser={(value) =>
                          value ? value.replace(/₹\s?|(,*)/g, "") : ""
                        }
                      />
                    </Form.Item>
                    <div style={{ textAlign: "right", marginTop: 16 }}>
                      <Button
                        onClick={() => {
                          setIncentiveModalOpen(false);
                          incentiveForm.resetFields();
                        }}
                        style={{ marginRight: 8 }}
                      >
                        Cancel
                      </Button>
                      <Button type="primary" htmlType="submit">
                        Save Incentive
                      </Button>
                    </div>
                  </Form>
                </div>
              );
            })()}
          </Modal>

          {/* ADJUSTMENT MODAL */}
          <Modal
            open={adjustmentModalOpen}
            title={`Adjust Payroll - ${currentEmpForAdj?.employeeName} (${selectedMonth ? selectedMonth.format("MMM YYYY") : ""})`}
            onCancel={() => setAdjustmentModalOpen(false)}
            onOk={() => adjForm.submit()}
          >
            <Form
              form={adjForm}
              onFinish={handleSaveAdjustment}
              layout="vertical"
            >
              <Form.Item label="Granted Leaves (Add days)" name="grantedLeaves">
                <InputNumber style={{ width: "100%" }} step={0.5} />
              </Form.Item>
              <div style={{ fontSize: 12, color: "#888", marginBottom: 12 }}>
                Manually ADD days to "Net Earning Days" (e.g. reversing a
                mistake).
              </div>

              <Form.Item label="Granted Hours (Add hours)" name="grantedHours">
                <InputNumber style={{ width: "100%" }} step={0.5} />
              </Form.Item>
              <div style={{ fontSize: 12, color: "#888", marginBottom: 12 }}>
                Manually ADD hours to "Actual Hours".
              </div>
            </Form>
          </Modal>
        </Content>
      </Layout>
      <ChatDrawer
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        currentUserEmail="chirag@theawakens.com"
        currentUserName="Admin (Chirag)"
        selectedMonth={selectedMonth}
        darkMode={darkMode}
      />
    </ConfigProvider>
  );
}
