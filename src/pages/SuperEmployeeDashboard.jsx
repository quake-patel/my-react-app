import React, { useState, useEffect } from "react";
import {
  Table,
  Empty,
  Button,
  Upload, // Added Upload
  Modal,
  Form,
  Input,
  message,
  ConfigProvider,
  Switch,
  theme,
  Card,
  Tag,
  Space,
  DatePicker,
  Row,
  Col,
  Statistic,
  Grid,
  Tooltip,
  Alert,
  List,
  Layout,
} from "antd";
import {
  ReloadOutlined,
  LogoutOutlined,
  EditOutlined,
  BulbOutlined,
  UploadOutlined,
  CheckOutlined,
  CloseOutlined,
  ClockCircleOutlined,
  PlusOutlined,
  MessageOutlined,
  DollarOutlined,
  RiseOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { db, auth } from "../firebase";
import ChatDrawer from "../components/ChatDrawer";
import {
  collection,
  getDocs,
  query,
  where,
  updateDoc,
  doc,
  deleteDoc,
  getDoc,
  setDoc,
  addDoc,

} from "firebase/firestore";

import Papa from "papaparse"; // Added Papa
import { signOut, onAuthStateChanged } from "firebase/auth";
import { useNavigate } from "react-router-dom";

import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";
import isSameOrBefore from "dayjs/plugin/isSameOrBefore";
dayjs.extend(customParseFormat);
dayjs.extend(isSameOrBefore);

const { darkAlgorithm, defaultAlgorithm } = theme;
const { Header, Content } = Layout;

const DARK_BG = "#000000";
const DARK_CARD = "#141414";

// Default Holidays (can be overridden by DB)
const DEFAULT_HOLIDAYS = [
  "2025-12-25", // Christmas
  "2025-01-26", // Republic Day
  "2025-10-20", // Diwali (Example)
];

const normalize = (v) => (typeof v === "string" ? v.trim() : "");

const getField = (row, variants = []) => {
  for (const v of variants) {
    if (row[v] !== undefined && row[v] !== null && row[v] !== "") return normalize(row[v]);
  }
  const rowKeys = Object.keys(row);
  for (const variant of variants) {
    const lowerVariant = variant.toLowerCase().trim();
    for (const key of rowKeys) {
      if (key.toLowerCase().trim() === lowerVariant) {
        const value = row[key];
        if (value !== undefined && value !== null && value !== "") return normalize(value);
      }
    }
  }
  return "";
};

const parseTimes = (timeValue, numberOfPunches) => {
  if (!timeValue) return [];
  let times = [];
  if (Array.isArray(timeValue)) timeValue = timeValue.filter((v) => v && v.trim()).join(", ");
  if (typeof timeValue === "string") {
    times = timeValue.split(",").map((t) => t.trim()).filter((t) => t && t.match(/^\d{1,2}:\d{2}$/));
  }
  if (numberOfPunches && numberOfPunches > 0) times = times.slice(0, numberOfPunches);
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
  if (!records || records.length === 0) return [];
  const holidayDates = new Set(
    (holidays || []).map((h) => formatStandardDate(h.date)),
  );

  const clones = records.map((r) => ({
    ...r,
    effectiveMinutes: r.dailyMinutes || 0,
    remainingShortMinutes: r.shortfallMinutes || 0,
    remainingExtraMinutes: r.extraMinutes || 0,
    isFilled: false,
    filledMinutes: 0,
    filledSubtitle: null,
    isDonor: false,
    lentMinutes: 0,
    lentSubtitle: null,
  }));

  const donors = [];
  const recipients = [];

  clones.forEach((r, idx) => {
    const d = parseStandardDate(r.date);
    const isWeekend = d.isValid() && (d.day() === 0 || d.day() === 6);
    const isHoliday = holidayDates.has(formatStandardDate(r.date));
    if (isWeekend || isHoliday || r.isMissing || r.isLeave) return;

    if (r.remainingExtraMinutes > 0) {
      donors.push(idx);
    } else if (r.remainingShortMinutes > 0) {
      recipients.push(idx);
    }
  });

  recipients.forEach((recipIdx) => {
    const recip = clones[recipIdx];
    if (recip.remainingShortMinutes <= 0) return;

    for (const donorIdx of donors) {
      const donor = clones[donorIdx];
      if (donor.remainingExtraMinutes <= 0) continue;

      const fillAmount = Math.min(
        recip.remainingShortMinutes,
        donor.remainingExtraMinutes,
      );
      if (fillAmount <= 0) continue;

      donor.remainingExtraMinutes -= fillAmount;
      donor.isDonor = true;
      donor.lentMinutes = (donor.lentMinutes || 0) + fillAmount;

      recip.remainingShortMinutes -= fillAmount;
      recip.effectiveMinutes = (recip.effectiveMinutes || 0) + fillAmount;
      recip.filledMinutes = (recip.filledMinutes || 0) + fillAmount;
      recip.isFilled = true;

      const donorDayObj = parseStandardDate(donor.date);
      const donorDayStr = donorDayObj.isValid()
        ? donorDayObj.format("ddd, D MMM")
        : donor.date;
      const recipDayObj = parseStandardDate(recip.date);
      const recipDayStr = recipDayObj.isValid()
        ? recipDayObj.format("ddd, D MMM")
        : recip.date;

      const fillH = Math.floor(fillAmount / 60);
      const fillM = String(fillAmount % 60).padStart(2, "0");
      const timeStr = `${fillH}:${fillM}`;

      recip.filledSubtitle = recip.filledSubtitle
        ? `${recip.filledSubtitle}, ${timeStr} from ${donorDayStr}`
        : `Filled ${timeStr} from ${donorDayStr}`;

      donor.lentSubtitle = donor.lentSubtitle
        ? `${donor.lentSubtitle}, ${timeStr} to ${recipDayStr}`
        : `Lent ${timeStr} to ${recipDayStr}`;

      if (recip.remainingShortMinutes <= 0) break;
    }
  });

  return clones;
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

export default function SuperEmployeeDashboard() {
  const [records, setRecords] = useState([]);
  const [requests, setRequests] = useState([]);
  const [incentives, setIncentives] = useState([]); // Added Incentives State
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [currentRecord, setCurrentRecord] = useState(null);
  const [userEmail, setUserEmail] = useState(null);
  const [darkMode, setDarkMode] = useState(true);

  const [selectedMonth, setSelectedMonth] = useState(dayjs());
  const [tableFilter, setTableFilter] = useState("all");
  const [tableSearch, setTableSearch] = useState("");
  const [detailedView, setDetailedView] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [holidays, setHolidays] = useState([]);
  const [holidayModalOpen, setHolidayModalOpen] = useState(false); // Added State
  const [adjustments, setAdjustments] = useState({});
  const [employeeId, setEmployeeId] = useState(null);
  const [form] = Form.useForm();
  const navigate = useNavigate();
  const [currentUserName, setCurrentUserName] = useState("");
  const [currentUserSalary, setCurrentUserSalary] = useState(0);
  const screens = Grid.useBreakpoint();

  /* ================= AUTH ================= */
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      if (!user) {
        navigate("/");
        return;
      }
      setUserEmail(user.email.toLowerCase());
    });
    return () => unsub();
  }, [navigate]);

   const fetchHolidays = async () => {
    try {
      const snap = await getDocs(collection(db, "holidays"));
      const data = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setHolidays(data);
    } catch {
      console.error("Failed to load holidays");
    }
  };

  /* ================= INCENTIVES ================= */
  const fetchIncentives = async () => {
    if (!employeeId) return;
    try {
        const q = query(collection(db, "Incentives"), where("employeeId", "==", employeeId));
        const snap = await getDocs(q);
        const data = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setIncentives(data);
    } catch (e) {
        console.error("Failed to fetch incentives", e);
    }
  };

  useEffect(() => {
      if (employeeId) fetchIncentives();
  }, [employeeId]);

  
  const [joiningDate, setJoiningDate] = useState(null); // Added Joining Date

    useEffect(() => {
        const fetchEmpId = async () => {
            if (!userEmail) return;
            const q = query(collection(db, "employees"), where("email", "==", userEmail));
            const snap = await getDocs(q);
            if (!snap.empty) {
                const empData = snap.docs[0].data();
                setEmployeeId(empData.employeeId);
                setCurrentUserName(empData.firstName ? `${empData.firstName} ${empData.lastName || ''}` : empData.employee);
                if (empData.salary) setCurrentUserSalary(Number(empData.salary));
                if (empData.joiningDate) setJoiningDate(empData.joiningDate); // Set Joining Date
            }
        };
        fetchEmpId();
    }, [userEmail]);

    useEffect(() => {
        const fetchAdjustments = async () => {
            if (!employeeId) return;
            const monthStr = selectedMonth.format("YYYY-MM");
            const key = `${employeeId}_${monthStr}`;
            try {
                const docRef = doc(db, "payroll_adjustments", key);
                const docSnap = await getDoc(docRef);
                if (docSnap.exists()) {
                    setAdjustments(prev => ({...prev, [monthStr]: docSnap.data()}));
                } else {
                    setAdjustments(prev => ({...prev, [monthStr]: { grantedLeaves: 0, grantedHours: 0, grantedShortageDates: [] }}));
                }
            } catch (e) {
                console.error("Failed to fetch adjustments", e);
            }
        };
        fetchAdjustments();
    }, [employeeId, selectedMonth]);



  const [uploading, setUploading] = useState(false);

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
          
          // Fix Date Parsing Priority: Prioritize MM/DD/YYYY for US formats
          const formats = [
              "DD-MM-YYYY", 
              "DD/MM/YYYY",
              "MM-DD-YYYY", 
              "MM/DD/YYYY", 
              "M/D/YYYY", 
              "M-D-YYYY", 
              "YYYY-MM-DD"
          ];
          
          let d = dayjs(date, formats, true); // Strict mode first
          if (!d.isValid()) {
             d = dayjs(date, formats, false); // Fallback to loose
          }
          
          if (d.isValid()) {
              date = d.format("YYYY-MM-DD");
          }

          if (!employeeId || !date) continue; // Skip incomplete

          const numberOfPunchesStr = getField(row, ["No. of Punches"]);
          const numberOfPunches = numberOfPunchesStr ? parseInt(numberOfPunchesStr, 10) : 0;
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
            employee: firstName ? `${firstName} (${employeeId || "N/A"})` : employeeId || "Unknown",
            department: department || "",
            date: date || "",
            numberOfPunches: punchTimes.length,
            punchTimes,
            inTime,
            outTime,
            hours: totalHours,
            uploadedAt: new Date().toISOString(),
          };

          // CRITICAL: Filter Removed as per User Request
          try {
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
                          where("date", "<=", maxDate)
                      );
                      const snapshot = await getDocs(q);
                      const deletePromises = [];
                      
                      snapshot.docs.forEach(docSnap => {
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
        fetchMyData(); // Refresh list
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




  /* ================= PAYROLL CALCULATIONS ================= */
  const calculateWorkingDays = (monthDayjs, joiningDate = null) => {
    if (!monthDayjs) return 0;
    const start = monthDayjs.clone().startOf("month");
    const end = monthDayjs.clone().endOf("month");
    
    // Adjust start date if joining date is in this month
    let actualStart = start;
    if (joiningDate) {
        const jDate = dayjs(joiningDate);
        if (jDate.isValid() && jDate.isSame(monthDayjs, 'month')) {
            actualStart = jDate;
        }
    }

    let workingDays = 0;
    const holidayDates = holidays.map(h => h.date);
    // Add defaults
    DEFAULT_HOLIDAYS.forEach(d => { if(!holidayDates.includes(d)) holidayDates.push(d) });
    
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

  /* ================= CALCULATIONS ================= */
  const getMonthlyPayroll = (employeeRecords) => {
    if (!selectedMonth) return { targetHours: 0, actualHours: 0, workingDays: 0, difference: 0, eligibleHours: 0, missingDays: [], totalLeaves: 0, passedWorkingDays: 0, passedTargetHours: 0, passedEligibleHours: 0 };
    
    // Prepare Holidays
    const holidayDates = holidays.map(h => h.date);
    DEFAULT_HOLIDAYS.forEach(d => { if(!holidayDates.includes(d)) holidayDates.push(d) });
    
    // Filter records for selected month
    const rawMonthlyRecords = employeeRecords.filter(r => {
        if (!r.date) return false;
        const d = dayjs(r.date, [
          "YYYY-MM-DD",
          "DD-MM-YYYY",
          "MM/DD/YYYY",
          "DD/MM/YYYY",
          "YYYY/MM/DD",
          "MM-DD-YYYY",
          "D-MMM-YYYY",
        ], false);
        return d.isValid() && d.isSame(selectedMonth, 'month');
    });

    const uniqueRecordsMap = new Map();
    rawMonthlyRecords.forEach(r => {
        if (uniqueRecordsMap.has(r.date)) {
            const existing = uniqueRecordsMap.get(r.date);
            if (r.isLeave && !existing.isLeave) uniqueRecordsMap.set(r.date, r);
            else if (!existing.isLeave) uniqueRecordsMap.set(r.date, r);
        } else {
            uniqueRecordsMap.set(r.date, r);
        }
    });
    const monthlyRecords = Array.from(uniqueRecordsMap.values());
    // sort chronologically for bank calculations
    monthlyRecords.sort((a, b) => dayjs(a.date).valueOf() - dayjs(b.date).valueOf());
    
    // Calculate Hours
    let actualHours = 0;
    let eligibleHours = 0;
    let passedEligibleHours = 0;
    const recordedDates = [];
    const shortDays = []; // NEW
    const zeroDays = []; // NEW
    const currentMonthAdj = adjustments[selectedMonth.format("YYYY-MM")] || { grantedLeaves: 0, grantedHours: 0, grantedShortageDates: [] };
    const today = dayjs();
    
    // --- GLOBAL HOURS BALANCING (User Request: Total Hours Pooling) ---
    // 1. Calculate Total Poolable Hours (Weekdays Only)
    let weekdayWorkedHours = 0;
    let weekdayPresentCount = 0; // NEW: Cap for pooled days
    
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

      const d = dayjs(r.date, ["YYYY-MM-DD", "DD-MM-YYYY", "MM/DD/YYYY", "DD/MM/YYYY", "YYYY/MM/DD", "MM-DD-YYYY", "D-MMM-YYYY"], false);
      const isWeekend = d.isValid() && (d.day() === 0 || d.day() === 6);
      const isHoliday = d.isValid() && holidayDates.includes(d.format("YYYY-MM-DD"));

      actualHours += dailyHours;

      let hoursToAdd = 0;
      if (isWeekend) {
        if (r.weekendApproved) {
          hoursToAdd = dailyHours;
        }
      } else {
        hoursToAdd = dailyHours;
      }

      eligibleHours += hoursToAdd;

      if (d.isValid() && d.isSameOrBefore(today, "day")) {
        passedEligibleHours += hoursToAdd;
      }

      if (!isWeekend && !isHoliday && !r.isLeave) {
        // Apply Granted Shortage (Virtual) for weekday pooling
        const isGranted = (currentMonthAdj.grantedShortageDates || []).includes(r.date);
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
    const boostedDates = []; // For UI compatibility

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

      const isGranted = (currentMonthAdj.grantedShortageDates || []).includes(r.date);
      if (isGranted && dailyHours < 8 && !r.isLeave) {
        dailyHours = 8;
      }

      const d = parseStandardDate(r.date);
      const isWeekend = d.isValid() && (d.day() === 0 || d.day() === 6);
      const dateKey = formatStandardDate(r.date);
      const isHoliday = d.isValid() && holidayDates.includes(dateKey);

      let earned = 0;
      if (isWeekend || isHoliday) {
        earned = 1; // Fixed credit for worked weekends/holidays
      } else if (!r.isLeave) {
        // Individual day credit follow simple 3h/8h rule for DISPLAY
        if (dailyHours >= 8 - (15 / 60)) {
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
    const fifoAdjusted = calculateAdjustedPresentDays(monthlyRecords, records);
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
    Object.keys(dateCredits).forEach(date => {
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

    // Rule: Overtime CAP.
    // Earned Days cannot exceed Present Days count.
    // Rule: Overtime CAP.
    // Earned Days cannot exceed Present Days count.
    // effectivelyEarnedDays = Math.min(effectivelyEarnedDays, presentDaysCount); // DISABLED to match Admin Strict Logic

    // Calculate Missing Days (Absences)
    const missingDays = [];
    const start = selectedMonth.clone().startOf("month");
    const end = selectedMonth.clone().endOf("month");
    
    // JOINING DATE LOGIC START
    let actualStart = start;
    if (joiningDate) {
        const jDate = dayjs(joiningDate);
        if (jDate.isValid() && jDate.isSame(selectedMonth, 'month')) {
            actualStart = jDate;
        }
    }
    // JOINING DATE LOGIC END

    let curr = actualStart.clone();
    let passedWorkingDays = 0;
 // NEW

    while (curr.isSameOrBefore(end)) {
        const dayStr = curr.format("YYYY-MM-DD");
        const day = curr.day();
        const isWeekend = day === 0 || day === 6;
        const isHoliday = holidayDates.includes(dayStr);
        const isFuture = curr.isAfter(today, 'day');
        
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

    missingDays.sort();

    // Calculate Target
    const workingDays = calculateWorkingDays(selectedMonth, joiningDate); // Pass joiningDate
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
    
    const leavesCount = monthlyRecords.filter(r => r.isLeave).length;
    const paidLeavesCount = monthlyRecords.filter(r => r.isLeave && r.leaveType && r.leaveType.toLowerCase() === "paid").length;


    // --- SANDWICH LEAVE LOGIC ---
    const sandwichDays = [];
    let sandwichDeduction = 0;

    // Helper: Check if Absent (Leave or Missing)
    const isAbsentOrLeave = (checkDateStr) => {
        // 1. Is it a Holiday?
        if (holidayDates.includes(checkDateStr)) return false;

        // 2. Check in Full Records (employeeRecords has full range)
        const record = employeeRecords.find(r => r.date === checkDateStr); 

        if (!record) {
            // Missing -> Absent ONLY if in the current month AND not in the future
            // Fixed: We don't assume absence for missing records in DIFFERENT months (e.g. cross-month sandwich)
            const checkDate = dayjs(checkDateStr);
            if (checkDate.isSame(selectedMonth, 'month')) {
                return checkDate.isSameOrBefore(today, 'day');
            }
            return false; // Assume not absent if missing in a different month
        }
        
        // 3-hour working threshold: < 3h is considered leave (for sandwich purposes)
        let dailyHours = 0;
        if (record.punchTimes && record.punchTimes.length > 0) {
            const { totalHours } = calculateTimes(record.punchTimes);
            if (totalHours) {
                const [h, m] = totalHours.split(":").map(Number);
                dailyHours = h + (m / 60);
            }
        } else if (record.hours) {
            const [h, m] = record.hours.split(":").map(Number);
            dailyHours = h + (m / 60);
        }
        
        // REFINED: Even if it's marked as Leave (isLeave: true), 
        // if they worked >= 3 hours, it is NOT an "Absence" for sandwich rule.
        if (dailyHours < 3) {
            // Refined: If it's a PAID leave, it's NOT an absence for sandwich purposes
            if (record.isLeave && record.leaveType?.toLowerCase() === "paid") return false;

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
    
    // Iterate through weekends/holidays in the month to check for Sandwich
    let sCurr = start.clone();
    let unworkedWeekendCount = 0;
    const cutoffDate = dayjs();

    while (sCurr.isSameOrBefore(end)) {
        const dayStr = sCurr.format("YYYY-MM-DD");
        const isWeekend = sCurr.day() === 6 || sCurr.day() === 0;
        const isHoliday = holidayDates.includes(dayStr);

        if (isWeekend) {
             // Count for Pay if NOT WORKED (Prevent Double Count)
             if (!recordedDates.includes(dayStr) && sCurr.isSameOrBefore(cutoffDate, 'day')) {
                 unworkedWeekendCount++;
             }
        }

        if (isWeekend || isHoliday) {
             // CHECK SANDWICH (Robust Logic)
             // Find nearest scheduled working day before
             let prev = sCurr.subtract(1, 'day');
             while (prev.isValid() && !isScheduledWorkingDay(prev.format('YYYY-MM-DD'))) {
                 prev = prev.subtract(1, 'day');
             }
             
             // Find nearest scheduled working day after
             let next = sCurr.add(1, 'day');
             while (next.isValid() && !isScheduledWorkingDay(next.format('YYYY-MM-DD'))) {
                 next = next.add(1, 'day');
             }
             
             if (isAbsentOrLeave(prev.format('YYYY-MM-DD')) && isAbsentOrLeave(next.format('YYYY-MM-DD'))) {
                 sandwichDays.push(dayStr);
                 sandwichDeduction++;
             }
        }
        sCurr = sCurr.add(1, 'day');
    }
    
    // SANDWICH LOGIC ENABLED full


    // --- HOLIDAY LOGIC ---
    let unworkedHolidayCount = 0;
    let hCurr = start.clone();
    while (hCurr.isSameOrBefore(end)) {
        const dayStr = hCurr.format("YYYY-MM-DD");
        const day = hCurr.day();
        const isWeekend = day === 0 || day === 6;
        if (!isWeekend && holidayDates.includes(dayStr)) {
             // Only count if NOT WORKED
             if (!recordedDates.includes(dayStr) && hCurr.isSameOrBefore(cutoffDate, 'day')) {
                unworkedHolidayCount++;
             }
        }
        hCurr = hCurr.add(1, 'day');
    }

    // --- SALARY CALCULATION (Synced with Admin) ---
    // Rule: Earned Days + Unworked Weekend + Unworked Holidays - Sandwich Deductions + Paid Leaves
    
    // Fix for "High Hours but Low Days"
    
    // STRICT LOGIC RESTORED:
    // 1 Full Day = 1.0
    // 1 Half Day = 0.5
    // No boosting. Discrepancy is handled by straight sum.

    // Rule: Overtime CAP.
    // Rule: Overtime CAP.
    // Earned Days cannot exceed Present Days count.
    // effectivelyEarnedDays = Math.min(effectivelyEarnedDays, presentDaysCount); // DISABLED to match Admin Strict Logic

    // New Formula: (Present Days + Unworked Weekends + Unworked Holidays)
    let daysForPay = effectivelyPayableDays + unworkedWeekendCount + unworkedHolidayCount + paidLeavesCount;
    
    // Calculate Billable Days (Denominator)
    const daysInCurrentMonth = selectedMonth.daysInMonth();

    // ADJUST FOR SANDWICH
    daysForPay -= sandwichDeduction;

    // Safety Cap: Net Earned cannot exceed total days in month
    if (daysForPay > daysInCurrentMonth) {
        daysForPay = daysInCurrentMonth;
    }

    // APPLY GRANTED LEAVES (User Adjustment)
    const monthlySalary = (currentUserSalary && currentUserSalary > 0) ? currentUserSalary : 30000;
    const dailyRate = monthlySalary / daysInCurrentMonth;
    
    // User Request: Calculate strictly based on Net Earned Days
    // Formula: Net Earned * Daily Rate (Dynamic Basis)
    let payableSalary = daysForPay * dailyRate;
    
    // Incentive
    const monthlyIncentives = incentives.filter(inc => inc.month === selectedMonth.format("YYYY-MM"));
    const incentiveAmount = monthlyIncentives.reduce((sum, inc) => sum + (Number(inc.amount) || 0), 0);
    payableSalary += incentiveAmount;

    if (presentDaysCount === 0 && paidLeavesCount === 0) {
        payableSalary = 0 + incentiveAmount;
    }
    
    if (payableSalary < 0) payableSalary = 0;

    return {
      workingDays,
      targetHours,
      actualHours,
      difference: eligibleHours - targetHours,
      eligibleHours,
      missingDays,
      shortDays, 
      zeroDays, // Export for UI
      boostedDates, // NEW
      totalLeaves: (missingDays.length + zeroDays.length + leavesCount) - paidLeavesCount,
      sandwichDays, 
      passedWorkingDays,
      passedTargetHours,
      passedEligibleHours,
      passedDifference: passedEligibleHours - passedTargetHours,
      // Salary specific exports
      payableSalary, 
      monthlySalary,
      incentiveAmount, 
      grantedLeaves: paidLeavesCount,
      grantedHours: currentMonthAdj.grantedHours || 0,
      grantedShortageDates: currentMonthAdj.grantedShortageDates || [],
      hasPenalty: effectivelyEarnedDays < presentDaysCount - 0.01,
      extraWorkedDays,
      unworkedWeekendCount,
      unworkedHolidayCount,
      paidLeavesCount,
      sandwichDeduction,
      // Per-date earned credit map for table
      dateCredits,
      presentDaysCount,
      // Net Earning Days Logic
      netEarningDays: effectivelyEarnedDays + unworkedWeekendCount + unworkedHolidayCount + paidLeavesCount - sandwichDeduction,
      daysInMonth: selectedMonth.daysInMonth(),
      creditBank: remainder, // Export pooled remainder as Bank
      totalExtraHours,
      totalRemainingHours,
      totalMonthHours: targetHours,
    };
  };

  /* ================= FETCH DATA ================= */
  const fetchMyData = React.useCallback(async () => {
    setLoading(true);
    try {
      const startOfMonth = selectedMonth.startOf('month');
      const endOfMonth = selectedMonth.endOf('month');

      // Fetch Extended Range (-7 to +7 days) for Sandwich Context
      const contextStart = startOfMonth.subtract(7, 'day').format('YYYY-MM-DD');
      const contextEnd = endOfMonth.add(7, 'day').format('YYYY-MM-DD');

      const q = query(
        collection(db, "punches"),
        where("date", ">=", contextStart),
        where("date", "<=", contextEnd)
      );
      const snap = await getDocs(q);
      const allData = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      
      // Filter for current user (robust email check)
      const data = allData.filter(d => 
          (d.email && d.email.toLowerCase() === userEmail) || 
          (d.employeeId && d.employeeId === employeeId) // Fallback to ID
      );
      
      // Sort Descending
      data.sort((a, b) => {
        const dateA = dayjs(a.date, ["YYYY-MM-DD", "DD-MM-YYYY", "MM/DD/YYYY", "DD/MM/YYYY", "YYYY/MM/DD"], false);
        const dateB = dayjs(b.date, ["YYYY-MM-DD", "DD-MM-YYYY", "MM/DD/YYYY", "DD/MM/YYYY", "YYYY/MM/DD"], false);
        if (!dateA.isValid()) return 1; 
        if (!dateB.isValid()) return -1;
        return dateB.valueOf() - dateA.valueOf();
      });
      
      setRecords(data);
    } catch {
      message.error("Failed to fetch data");
    }
    setLoading(false);
  }, [userEmail, selectedMonth, employeeId]);

  const fetchRequests = React.useCallback(async () => {
    try {
      const snap = await getDocs(collection(db, "requests"));
      const data = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      
      data.sort((a, b) => {
        const dateA = dayjs(a.date, ["YYYY-MM-DD", "DD-MM-YYYY", "MM/DD/YYYY", "DD/MM/YYYY", "YYYY/MM/DD"], false);
        const dateB = dayjs(b.date, ["YYYY-MM-DD", "DD-MM-YYYY", "MM/DD/YYYY", "DD/MM/YYYY", "YYYY/MM/DD"], false);
        if (!dateA.isValid()) return 1; 
        if (!dateB.isValid()) return -1;
        return dateB.valueOf() - dateA.valueOf();
      });

      // Filter requests by user? The original code didn't seems to filter requests by user, 
      // but logic suggests we should. However, sticking to optimization:
      // Assuming 'requests' collection is small or irrelevant to the Quota issue compared to punches.
      setRequests(data);
    } catch {
      console.error("Failed to fetch requests");
    }
  }, []);

  useEffect(() => {
    if (userEmail) {
      fetchMyData();
      fetchRequests();
      fetchHolidays();
    }
  }, [userEmail, fetchMyData, fetchRequests]); // fetchMyData now depends on selectedMonth, so this triggers on month change

  // Render helper to avoid duplication
  const renderPayrollStats = (payroll, darkMode) => (
      <div style={{ 
          marginBottom: 16, 
          padding: "12px 16px", 
          background: darkMode ? "#1f1f1f" : "#fff", 
          borderRadius: 8,
          boxShadow: darkMode ? "0 2px 8px rgba(0,0,0,0.5)" : "0 2px 8px rgba(0,0,0,0.05)",
          border: darkMode ? "1px solid #303030" : "1px solid #f0f0f0"
      }}>
          {/* COMPACT STATS ROW */}
          <Row gutter={[16, 16]} align="middle">

              <Col xs={12} sm={4}>
                  <Statistic 
                    title="Net Earned" 
                    value={payroll.netEarningDays} 
                    suffix={
                        <span>
                            {`/ ${payroll.daysInMonth} (Bank: ${payroll.creditBank ? payroll.creditBank.toFixed(2) : 0})`}
                            {payroll.shortDays && payroll.shortDays.length > 0 && payroll.hasPenalty && (
                                <Tooltip title="Warning: Short hours detected on some days (Risk of Half Day)">
                                    <span style={{width: 8, height: 8, borderRadius: '50%', background: '#faad14', display: 'inline-block', marginLeft: 8, verticalAlign: 'middle'}}></span>
                                </Tooltip>
                            )}
                        </span>
                    }
                    valueStyle={{ fontSize: 16, fontWeight: 600, color: payroll.netEarningDays < payroll.daysInMonth ? "#cf1322" : "#3f8600" }} 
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
                    valueStyle={{ fontSize: 16, color: (payroll.paidLeavesCount > 0) ? "#52c41a" : "#faad14", fontWeight: 600 }} 
                    suffix={payroll.paidLeavesCount > 0 ? <span style={{fontSize:11, color:'#888', marginLeft:5}}>(-{payroll.paidLeavesCount} Pd)</span> : null}
                  />
              </Col>
              <Col xs={12} sm={3}>
                  <Statistic 
                    title="Present Hours" 
                    value={payroll.passedEligibleHours.toFixed(2)} 
                    suffix={<span style={{fontSize: 12, color: '#888'}}>/ {payroll.targetHours}h</span>}
                    valueStyle={{ fontSize: 16, fontWeight: 600, color: "#1890ff" }} 
                  />
              </Col>
              <Col xs={12} sm={3}>
                  <Statistic 
                    title="Hours Short by" 
                    value={Math.abs(payroll.passedDifference).toFixed(2)} 
                    prefix={payroll.passedDifference >= 0 ? <PlusOutlined style={{fontSize: 14}}/> : <></>} 
                    suffix={<span style={{fontSize: 12, color: '#888'}}>h {payroll.passedDifference >= 0 ? "Ahead" : "Behind"}</span>}
                    valueStyle={{ fontSize: 16, color: payroll.passedDifference < 0 ? "#ff4d4f" : "#52c41a", fontWeight: 600 }} 
                  />
              </Col>
              <Col xs={12} sm={3}>
                  <Statistic 
                    title="Total Extra Hours" 
                    value={payroll.totalExtraHours ? payroll.totalExtraHours.toFixed(2) : "0.00"} 
                    prefix={<PlusOutlined style={{fontSize: 14}}/>} 
                    suffix={<span style={{fontSize: 12, color: '#888'}}>h</span>}
                    valueStyle={{ fontSize: 16, fontWeight: 600, color: "#52c41a" }} 
                  />
              </Col>
              <Col xs={12} sm={3}>
                  <Statistic 
                    title="Total Remaining Hours" 
                    value={payroll.totalRemainingHours ? payroll.totalRemainingHours.toFixed(2) : "0.00"} 
                    suffix={<span style={{fontSize: 12, color: '#888'}}>h</span>}
                    valueStyle={{ fontSize: 16, fontWeight: 600, color: (payroll.totalRemainingHours || 0) > 0 ? "#faad14" : "#52c41a" }} 
                  />
              </Col>
              <Col xs={12} sm={4}>
                  <Statistic 
                    title="Total Month Hours" 
                    value={payroll.targetHours ? payroll.targetHours.toFixed(2) : "0.00"} 
                    suffix={<span style={{fontSize: 12, color: '#888'}}>h</span>}
                    valueStyle={{ fontSize: 16, fontWeight: 600, color: "#1890ff" }} 
                  />
              </Col>

          </Row>

          {/* COLLAPSIBLE DETAILS SECTION */}
          {((payroll.shortDays && payroll.shortDays.length > 0) || 
            (payroll.zeroDays && payroll.zeroDays.length > 0) || 
            (payroll.missingDays && payroll.missingDays.length > 0) ||
            (payroll.pendingWeekends && payroll.pendingWeekends.length > 0) ||
            (payroll.boostedDates && payroll.boostedDates.length > 0)) && (
              
              <Row gutter={[16, 16]} style={{marginTop: 12}}>
                  
                  {/* Pending Requests Status - Employee View */}
                  {payroll.pendingWeekends && payroll.pendingWeekends.length > 0 && (
                    <Col span={24}>
                        <div style={{ fontSize: 12, fontWeight: "bold", color: "#faad14", marginBottom: 6 }}>
                            <ClockCircleOutlined /> Weekend Approvals Pending ({payroll.pendingWeekends.length})
                        </div>
                        {payroll.pendingWeekends.map(pw => (
                            <div key={pw.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4, background: darkMode ? "#222" : "#fffbe6", padding: "4px 8px", borderRadius: 4, border: "1px solid #faad14", color: darkMode ? "#e6f7ff" : "inherit" }}>
                                <span style={{ fontSize: 12 }}>{pw.date} — {pw.dailyHours.toFixed(2)}h</span>
                                <Tag color="orange" style={{fontSize: 10}}>Waiting Admin</Tag>
                            </div>
                        ))}
                    </Col>
                  )}

                  {/* Boosted Dates */}
                  {payroll.boostedDates && payroll.boostedDates.length > 0 && (
                    <Col span={24}>
                        <div style={{ fontSize: 12, fontWeight: "bold", color: "#52c41a", marginBottom: 6 }}>
                            <RiseOutlined /> Boosted Days ({payroll.boostedDates.length})
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                            {payroll.boostedDates.map(date => (
                                <Tag key={date} color="green" style={{ fontSize: 11 }}>{date}</Tag>
                            ))}
                        </div>
                    </Col>
                  )}

              </Row>
          )}
      </div>
  );

  /* ================= LOGOUT ================= */
  const handleLogout = async () => {
    await signOut(auth);
    navigate("/");
  };

  /* ================= EDIT (Self) ================= */
  const openEdit = React.useCallback((record) => {
    setCurrentRecord(record);
    const punches =
      record.punchTimes && record.punchTimes.length > 0
        ? record.punchTimes.join(", ")
        : [record.inTime, record.outTime]
            .filter((t) => t && t !== "-")
            .join(", ");
    form.setFieldsValue({
      inTime: record.inTime,
      outTime: record.outTime,
      punchTimes: punches,
    });
    setEditOpen(true);
  }, [form]);

  const handleUpdate = async (values) => {
    // Make sure we calculate from the *Punch Times*, not just assume manual input is correct
    const punchTimes = values.punchTimes.split(",").map((t) => t.trim()).filter(Boolean);
    const { inTime, outTime, totalHours } = calculateTimes(punchTimes);

    // Validate if calculation worked (simple check)
    if (!inTime || !outTime) {
         message.error("Invalid punch times format");
         return;
    }

    const [inH, inM] = inTime.split(":").map(Number);
    const [outH, outM] = outTime.split(":").map(Number);
    const minutes = outH * 60 + outM - (inH * 60 + inM);

    if (minutes < 0) {
      message.error("Calculated Out Time is before In Time");
      return;
    }

    await updateDoc(doc(db, "punches", currentRecord.id), {
      inTime,
      outTime,
      punchTimes,
      numberOfPunches: punchTimes.length,
      hours: totalHours,
      isEdited: true
    });

    message.success("Punch updated (times auto-calculated)");
    setEditOpen(false);
    fetchMyData();
  };

  /* ================= REQUESTS ================= */
  const handleApproveRequest = async (req) => {
    try {
      if (req.punchId) {
          // 1. Standard Punch Update Request (Has ID and Times)
          await updateDoc(doc(db, "punches", req.punchId), {
            inTime: req.inTime,
            outTime: req.outTime,
            punchTimes: req.punchTimes,
            numberOfPunches: req.numberOfPunches,
            hours: req.hours,
            isEdited: true
          });
          message.success("Record updated successfully");

      } else if (req.type === 'Leave Request') {
          // 2. Leave Request (Create/Update Punch as Leave)
          // Find existing punch for this date/email to avoid duplicates
          const q = query(
            collection(db, "punches"), 
            where("email", "==", req.email), 
            where("date", "==", req.date)
          );
          const snap = await getDocs(q);
          
          if (!snap.empty) {
              // Update existing
              await updateDoc(doc(db, "punches", snap.docs[0].id), {
                 isLeave: true,
                 leaveType: 'Unpaid', // Default to Unpaid, Admin can change
                 isEdited: true
              });
          } else {
              // Create new Leave Record
              await addDoc(collection(db, "punches"), {
                  email: req.email,
                  date: req.date,
                  isLeave: true,
                  leaveType: 'Unpaid',
                  punchTimes: [],
                  hours: "0:00",
                  employeeId: req.employeeId || "",
                  firstName: req.employeeName || "", 
                  isEdited: true
              });
          }
          message.success("Leave marked for " + req.date);

      } else {
          // 3. Generic Request (Missing Entry etc.) with NO data
          // We cannot auto-update data because we don't know what the times should be.
          // Just acknowledge and remove the request.
          message.info("Request approved. Please manually update the record if needed.");
      }

      // Delete the request
      await deleteDoc(doc(db, "requests", req.id));
      fetchRequests();
      
      // If we updated our own record, refresh self data
      if (req.email === userEmail) fetchMyData();
      
    } catch (e) {
      console.error(e);
      message.error("Failed to approve request: " + e.message);
    }
  };

  const handleRejectRequest = async (id) => {
    try {
      await deleteDoc(doc(db, "requests", id));
      message.success("Request rejected");
      fetchRequests();
    } catch {
      message.error("Failed to reject request");
    }
  };


  /* ================= HELPERS (New) ================= */
  const formatDuration = (hoursDecimal) => {
    if (!hoursDecimal || hoursDecimal <= 0) return "0:00:00";
    const h = Math.floor(hoursDecimal);
    const m = Math.floor((hoursDecimal - h) * 60);
    const s = Math.round(((hoursDecimal - h) * 60 - m) * 60);
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const getDayOfWeek = (dateStr) => {
    const d = parseStandardDate(dateStr);
    return d.isValid() ? d.format("dddd, MMMM DD, YYYY") : dateStr;
  };

  const toggleHighlight = React.useCallback(async (record, timeVal) => {
    if (!timeVal) return;
    try {
      const currentHighlights = record.highlightedTimes || [];
      let newHighlights;
      if (currentHighlights.includes(timeVal)) {
        newHighlights = currentHighlights.filter(t => t !== timeVal);
      } else {
        newHighlights = [...currentHighlights, timeVal];
      }
      
      await updateDoc(doc(db, "punches", record.id), {
        highlightedTimes: newHighlights
      });
      message.success("Time highlight updated");
      fetchMyData(); 
    } catch (e) {
      console.error(e);
      message.error("Failed to update highlight");
    }
  }, [fetchMyData]);



  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [requestDate, setRequestDate] = useState(null);
  const [requestType, setRequestType] = useState("");
  const [requestReason, setRequestReason] = useState("");

  const submitDirectRequest = async () => {
       if (!requestReason) {
           message.error("Please provide a reason");
           return;
       }
       try {
           const empQ = query(collection(db, "employees"), where("email", "==", userEmail));
           const empSnap = await getDocs(empQ);
           let empId = "";
           let empName = "";
           if (!empSnap.empty) {
               empId = empSnap.docs[0].data().employeeId;
               empName = empSnap.docs[0].data().firstName;
           }

           await addDoc(collection(db, "requests"), {
              email: userEmail,
              date: requestDate,
              type: requestType, // 'Leave Request' or 'Missing Entry Correction'
              reason: requestReason,
              status: "pending",
              createdAt: new Date().toISOString(),
              employeeId: empId,
              employeeName: empName || userEmail
           });
           message.success("Request sent");
           setRequestModalOpen(false);
       } catch (e) {
           console.error(e);
           message.error("Failed to send request");
       }
  };

  const openRequestModal = (date, type) => {
      setRequestDate(date);
      setRequestType(type);
      setRequestReason("");
      setRequestModalOpen(true);
  };



    /* ================= COMPUTED DATA ================= */
  const payroll = React.useMemo(() => getMonthlyPayroll(records), [records, selectedMonth, holidays, joiningDate, adjustments, incentives]);
  
  const dataSource = React.useMemo(() => {
      // 1. Process existing records
      const processedRecords = records.map(r => {
        const d = parseStandardDate(r.date);
        const dayOfWeekIndex = d.day(); // 0=Sun, 6=Sat
        const isWeekend = dayOfWeekIndex === 0 || dayOfWeekIndex === 6;
        
        // Check if it is a holiday
        const normalizedDate = formatStandardDate(r.date);
        const holidayDates = holidays.map(h => formatStandardDate(h.date));
        const holidayEntry = holidays.find(h => formatStandardDate(h.date) === normalizedDate);
        const holidayName = holidayEntry ? holidayEntry.name : "";
        const isHolidayDate = holidayDates.includes(normalizedDate);
        const isBoosted =
          (payroll.boostedDates || []).includes(normalizedDate) ||
          (payroll.boostedDates || []).includes(r.date);
        const sortedPunches = (r.punchTimes || []).sort();
        
        // Hours Calc
        let dailyHours = 0;
        if (r.punchTimes && r.punchTimes.length > 0) {
            const { totalHours } = calculateTimes(r.punchTimes);
            if (totalHours) {
                 const [h, m] = totalHours.split(":").map(Number);
                 dailyHours = h + (m/60);
            }
        } else if (r.hours) {
           const [h, m] = r.hours.split(":").map(Number);
           dailyHours = h + (m/60);
        }

        const targetHours = isWeekend ? 0 : 8;
        const shortfall = targetHours - dailyHours;
        const hoursShortBy = shortfall > 0 ? shortfall : 0;
        const extraHours = dailyHours > targetHours ? dailyHours - targetHours : 0;
        
        let isLowHoursLeave = false;
        if (!isWeekend && dailyHours < 3 && !r.isLeave) {
            isLowHoursLeave = true;
        }
        
        const weekendCheck = isWeekend ? 1 : 0;
        // Present Days: use credit map from payroll
        const earnedCredit =
          payroll.dateCredits?.[normalizedDate] ??
          (payroll.dateCredits?.[r.date] ||
            (dailyHours >= 8 - 15 / 60 ? 1 : dailyHours >= 3 ? 0.5 : 0));

        const dailyMinutes = Math.round(dailyHours * 60);
        const shortfallMinutes = Math.round(hoursShortBy * 60);
        const extraMinutes = Math.round(extraHours * 60);

        let statusType = "full";
        if (isWeekend) statusType = "weekend";
        else if (isHolidayDate) statusType = "holiday";
        else if (dailyMinutes === 0) statusType = "absent";
        else if (dailyMinutes < 180) statusType = "low";
        else if (dailyMinutes < 480) statusType = "short";
        else if (dailyMinutes > 480) statusType = "extra";

        return {
           ...r,
           fullDate: getDayOfWeek(r.date) + (holidayName ? ` - ${holidayName}` : ""),
           sortedPunches,
           dailyMinutes,
           shortfallMinutes,
           extraMinutes,
           statusType,
           targetHoursFormatted: isWeekend ? "0:00:00" : "8:00:00",
           presentHoursFormatted: formatDuration(dailyHours),
           hoursShortByFormatted: formatDuration(hoursShortBy),
           totalExtraHoursFormatted: formatDuration(extraHours),
           timeFilledFormatted: "0:00:00",
           totalRemainingHoursFormatted: formatDuration(hoursShortBy),
           totalMonthHoursFormatted: formatDuration(payroll.targetHours || 0),
           presentDays: earnedCredit,
           leaveCheck: (r.isLeave || isLowHoursLeave) ? 1 : 0,
           daySwapOff: 0,
           weekendCheck,
           paidHolidays: holidayName ? 1 : 0,
           isWeekend,
           isHolidayRow: !!holidayName,
           isBoosted: isBoosted
        };
      });

      // 2. Filter by month
      const filtered = processedRecords.filter(r => {
        if(!selectedMonth) return true;
        const d = parseStandardDate(r.date);
        return d.isValid() && d.isSame(selectedMonth, 'month');
      });

      // 3. Add Missing Days
      const missing = (payroll.missingDays || []).map(date => {
          const d = parseStandardDate(date);
          const dayOfWeekIndex = d.day();
          const isWeekend = dayOfWeekIndex === 0 || dayOfWeekIndex === 6;
          
          return {
            id: `missing-${date}`,
            date: date,
            fullDate: getDayOfWeek(date),
            in1: "", out1: "", in2: "", out2: "", in3: "",
            dailyMinutes: 0,
            shortfallMinutes: isWeekend ? 0 : 480,
            extraMinutes: 0,
            statusType: isWeekend ? "weekend" : "absent",
            targetHoursFormatted: isWeekend ? "0:00:00" : "8:00:00",
            presentHoursFormatted: "0:00:00",
            hoursShortByFormatted: isWeekend ? "0:00:00" : "8:00:00",
            totalExtraHoursFormatted: "0:00:00",
            timeFilledFormatted: "0:00:00",
            totalRemainingHoursFormatted: isWeekend ? "0:00:00" : "8:00:00",
            totalMonthHoursFormatted: formatDuration(payroll.targetHours || 0),
            presentDays: 0, // Absent
            leaveCheck: isWeekend ? 0 : 1, // Using 1 for Absent on Weekdays as requested ("show as Leave")
            daySwapOff: 0,
            weekendCheck: isWeekend ? 1 : 0,
            paidHolidays: 0,
            isMissing: true,
            isWeekend
          };
      });
      
      // 4. Add Holiday Rows (for unworked holidays)
      const holidayRows = holidays.filter(h => {
          if(!selectedMonth) return true;
          const d = parseStandardDate(h.date);
          return d.isValid() && d.isSame(selectedMonth, 'month');
      }).filter(h => {
          // Exclude if already in records (worked)
          const inRecords = records.some(r => formatStandardDate(r.date) === formatStandardDate(h.date));
          return !inRecords; 
      }).map(h => {
           const d = parseStandardDate(h.date);
           const dayOfWeekIndex = d.day();
           const isWeekend = dayOfWeekIndex === 0 || dayOfWeekIndex === 6;
           
           return {
             id: `holiday-${h.date}`,
             date: h.date,
             fullDate: getDayOfWeek(h.date) + ` - ${h.name} (Holiday)`,
             in1: "", out1: "", in2: "", out2: "", in3: "",
             dailyMinutes: 0,
             shortfallMinutes: 0,
             extraMinutes: 0,
             statusType: "holiday",
             targetHoursFormatted: "8:00:00",
             presentHoursFormatted: "0:00:00", // Not worked
             hoursShortByFormatted: "0:00:00", // No shortage for holiday
             totalExtraHoursFormatted: "0:00:00",
             timeFilledFormatted: "0:00:00",
             totalRemainingHoursFormatted: "0:00:00",
             totalMonthHoursFormatted: formatDuration(payroll.targetHours || 0),
             presentDays: 1, // Counts as present
             leaveCheck: 0,
             weekendCheck: isWeekend ? 1 : 0,
             paidHolidays: 1,
             isMissing: false,
             isWeekend,
             isHolidayRow: true
           };
      });

      const combined = [...filtered, ...missing, ...holidayRows];
      
      // 5. Sort Ascending
      combined.sort((a, b) => {
        const dateA = parseStandardDate(a.date);
        const dateB = parseStandardDate(b.date);
        if (!dateA.isValid()) return 1;
        if (!dateB.isValid()) return -1;
        return dateA.valueOf() - dateB.valueOf();
      });
      
      const adjustedRecords = calculateAdjustedPresentDays(combined, records, payroll);

      // Synchronize Net Earned with actual Adjusted Present Days from the table
      const totalAdjustedWeekdayDays = adjustedRecords.reduce((sum, r) => {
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
        const dailyRate = (payroll.monthlySalary || 30000) / payroll.daysInMonth;
        payroll.payableSalary = Math.max(
          0,
          actualNetEarned * dailyRate + (payroll.incentiveAmount || 0),
        );
      }

      return calculateFilledHoursLedger(adjustedRecords, holidays);
  }, [records, payroll, selectedMonth, userEmail, holidays, adjustments]);

  const maxPunches = React.useMemo(() => {
    if (!dataSource || dataSource.length === 0) return 0;
    return Math.max(0, ...dataSource.map(r => (r.sortedPunches || []).length));
  }, [dataSource]);

  const maxPairs = Math.max(3, Math.ceil(maxPunches / 2));

  const columns = React.useMemo(() => {
    const punchCols = [];
    for (let i = 0; i < maxPairs; i++) {
        punchCols.push({
            title: `In ${i+1}`,
            dataIndex: ["sortedPunches", i*2],
            width: 100,
            align: "center",
            onCell: (record) => ({ onDoubleClick: () => record.sortedPunches && toggleHighlight(record, record.sortedPunches[i*2]) }),
            render: (t, r) => {
              const isHighlighted = (r.highlightedTimes || []).includes(t) && t;
              const comment = (r.highlightComments || {})[t];
              return isHighlighted ? (
                  <Tooltip title={comment}>
                      <span style={{ background: '#fffb8f', fontWeight: 'bold', padding: '2px 4px', borderRadius: 4, color: 'black' }}>{t}</span>
                  </Tooltip>
              ) : t;
            }
        });
        punchCols.push({
            title: `Out ${i+1}`,
            dataIndex: ["sortedPunches", i*2+1],
            width: 100,
            align: "center",
            onCell: (record) => ({ onDoubleClick: () => record.sortedPunches && toggleHighlight(record, record.sortedPunches[i*2 + 1]) }),
            render: (t, r) => {
              const isHighlighted = (r.highlightedTimes || []).includes(t) && t;
              const comment = (r.highlightComments || {})[t];
              return isHighlighted ? (
                  <Tooltip title={comment}>
                      <span style={{ background: '#fffb8f', fontWeight: 'bold', padding: '2px 4px', borderRadius: 4, color: 'black' }}>{t}</span>
                  </Tooltip>
              ) : t;
            }
        });
    }

    return [
      { title: "Date", dataIndex: "fullDate", width: 220, fixed: 'left' },
      ...punchCols,
      { title: "Total Hours", dataIndex: "targetHoursFormatted", width: 100, align: "center" },
      { title: "Present Hours", dataIndex: "presentHoursFormatted", width: 120, align: "center" },
      { title: "Hours Short by", dataIndex: "hoursShortByFormatted", width: 120, align: "center" },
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
      { title: "Present Days", dataIndex: "presentDays", width: 100, align: "center", render: (v) => <span style={{ color: v ? "green" : "red" }}>{v}</span> },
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
      { title: "Leave check", dataIndex: "leaveCheck", width: 100, align: "center" },
      { title: "Day Swap off", dataIndex: "daySwapOff", width: 100, align: "center" },
      { title: "Weekend Checks", dataIndex: "weekendCheck", width: 120, align: "center", render: (v) => v ? 1 : 0 },
      { title: "Paid Holidays", dataIndex: "paidHolidays", width: 100, align: "center" },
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
        width: 100,
        fixed: 'right',
        render: (_, r) => {
          if (r.isMissing || r.isLeave || r.isWeekend) return null;
          return (
              <Button type="link" icon={<EditOutlined />} onClick={() => openEdit(r)}>
              Edit
              </Button>
          );
        },
      },
    ];
  }, [maxPairs, toggleHighlight, openEdit]);

  const themeColors = {
    bgApp: darkMode ? "#060b13" : "#f8fafc",
    headerBg: darkMode ? "#0b1320" : "#ffffff",
    headerBorder: darkMode ? "1px solid #1a2639" : "1px solid #e2e8f0",
    headerTitle: darkMode ? "#f8fafc" : "#0f172a",
    bgCard: darkMode ? "#0c1524" : "#ffffff",
    border: darkMode ? "#1a2639" : "#e2e8f0",
    borderLight: darkMode ? "#223147" : "#cbd5e1",
    cardShadow: darkMode
      ? "0 4px 20px rgba(0, 0, 0, 0.4)"
      : "0 2px 8px rgba(0, 0, 0, 0.04)",
    textPrimary: darkMode ? "#f8fafc" : "#0f172a",
    textSecondary: darkMode ? "#94a3b8" : "#64748b",
    textMuted: darkMode ? "#64748b" : "#94a3b8",
    progressBarTrack: darkMode ? "#1e293b" : "#e2e8f0",
    inactivePillBg: darkMode ? "#101b2d" : "#f1f5f9",
    inactivePillText: darkMode ? "#94a3b8" : "#475569",
    inactivePillBorder: darkMode ? "1px solid #1e2c42" : "1px solid #e2e8f0",
    searchBg: darkMode ? "#0b1320" : "#ffffff",
    searchBorder: darkMode ? "#1e2c42" : "#cbd5e1",
    searchText: darkMode ? "#f8fafc" : "#0f172a",
    bannerBg: darkMode ? "rgba(180, 83, 9, 0.15)" : "#fef3c7",
    bannerBorder: darkMode ? "1px solid rgba(245, 158, 11, 0.3)" : "1px solid #fde68a",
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
          barColor = darkMode ? "#c084fc" : "#9333ea";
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
      render: (_, r) => {
        if (r.isMissing || r.isLeave || r.isWeekend) return null;
        return (
          <Button
            type="link"
            size="small"
            icon={<EditOutlined style={{ fontSize: 12 }} />}
            onClick={() => openEdit(r)}
            style={{ color: "#2563eb", padding: 0 }}
          >
            Edit
          </Button>
        );
      },
    },
  ];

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
    (dataSource || []).forEach((r) => {
      counts.all++;
      if (r.isFilled) counts.filled++;
      if (r.statusType === "absent") counts.absent++;
      else if (r.statusType === "low") counts.low++;
      else if (r.statusType === "short") counts.short++;
      else if (r.statusType === "extra") counts.extra++;
      else if (r.statusType === "full") counts.full++;
    });
    return counts;
  }, [dataSource]);

  const displayedRecords = React.useMemo(() => {
    let list = dataSource || [];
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
  }, [dataSource, tableFilter, tableSearch]);

  const shortDaysSummary = React.useMemo(() => {
    return getShortDaysSummary(dataSource, payroll);
  }, [dataSource, payroll]);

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
                Super employee dashboard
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
                  onClick={() => { fetchMyData(); fetchRequests(); fetchHolidays(); }}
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
          {/* Actions Bar */}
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
              </div>
            </Col>
          </Row>

          {/* Employee Header Info */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              marginBottom: 16,
              flexWrap: "wrap",
              gap: 8,
            }}
          >
            <div>
              <span
                style={{
                  fontSize: 22,
                  fontWeight: 700,
                  color: themeColors.textPrimary,
                  marginRight: 8,
                }}
              >
                {currentUserName || "Super Employee"}
              </span>
              <span style={{ color: themeColors.textMuted, fontSize: 14 }}>
                · {userEmail} {selectedMonth ? `· ${selectedMonth.format("MMMM YYYY")}` : ""}
              </span>
            </div>
          </div>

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
                  Number(payroll.netEarningDays) >=
                  Number(payroll.daysInMonth);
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
                        {payroll.netEarningDays}
                      </span>
                      <span
                        style={{
                          fontSize: 18,
                          color: themeColors.textSecondary,
                          fontWeight: 500,
                        }}
                      >
                        / {payroll.daysInMonth}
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
                            (payroll.netEarningDays /
                              payroll.daysInMonth) *
                              100,
                          )}%`,
                          background: netEarnedColor,
                        }}
                      />
                    </div>
                    <div style={{ color: themeColors.textMuted, fontSize: 11 }}>
                      Includes{" "}
                      {payroll.creditBank
                        ? payroll.creditBank.toFixed(2)
                        : 0}{" "}
                      days from bank ·{" "}
                      {payroll.totalLeaves || 0} leaves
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
                  (payroll.missingDays || []).length;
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
                        {payroll.passedWorkingDays}
                      </span>
                      <span
                        style={{
                          fontSize: 18,
                          color: themeColors.textSecondary,
                          fontWeight: 500,
                        }}
                      >
                        / {payroll.workingDays}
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
                    {payroll.passedEligibleHours
                      ? payroll.passedEligibleHours.toFixed(2)
                      : "0.00"}
                  </span>
                </div>
                <div
                  style={{ color: themeColors.textMuted, fontSize: 12, marginTop: 22 }}
                >
                  of {payroll.targetHours || 0}h target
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
                  {payroll.passedDifference < 0
                    ? "Behind by"
                    : "Ahead by"}
                </div>
                <div style={{ marginTop: 8 }}>
                  <span
                    style={{
                      fontSize: 32,
                      fontWeight: 700,
                      color:
                        payroll.passedDifference < 0
                          ? darkMode ? "#f87171" : "#dc2626"
                          : darkMode ? "#34d399" : "#16a34a",
                    }}
                  >
                    {Math.abs(payroll.passedDifference).toFixed(
                      2,
                    )}
                    h
                  </span>
                </div>
                <div
                  style={{ color: themeColors.textMuted, fontSize: 12, marginTop: 22 }}
                >
                  {payroll.passedDifference < 0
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
                    {(payroll.totalExtraHours || 0).toFixed(2)}
                    h
                  </span>
                </div>
                <div
                  style={{ color: themeColors.textMuted, fontSize: 12, marginTop: 22 }}
                >
                  in bank:{" "}
                  {payroll.creditBank
                    ? payroll.creditBank.toFixed(2)
                    : "0.00"}
                </div>
              </div>
            </Col>
          </Row>

          {/* Warning Banner */}
          {shortDaysSummary && (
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
                      shortDaysSummary.lastShortDay.date,
                    ).format("ddd, D MMM")}{" "}
                    had the lowest hours:{" "}
                    {shortDaysSummary.lastShortDay
                      .presentHoursFormatted
                      ? shortDaysSummary.lastShortDay.presentHoursFormatted.replace(
                          /:00$/,
                          "",
                        )
                      : "0:00"}{" "}
                    worked,{" "}
                    {shortDaysSummary.lastShortDay
                      .hoursShortByFormatted
                      ? shortDaysSummary.lastShortDay.hoursShortByFormatted.replace(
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
                    {shortDaysSummary.netDeficitFormatted
                      ? shortDaysSummary.netDeficitFormatted.replace(
                          /:00$/,
                          "",
                        )
                      : "0:00"}{" "}
                    (after using the{" "}
                    {shortDaysSummary.bankFormatted
                      ? shortDaysSummary.bankFormatted.replace(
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
                  openEdit(shortDaysSummary.lastShortDay)
                }
              >
                Edit{" "}
                {dayjs(
                  shortDaysSummary.lastShortDay.date,
                ).format("D MMM")}
              </Button>
            </div>
          )}

          {/* REQUESTS SECTION */}
          {requests.length > 0 && (
            <Card 
              title="Pending Requests" 
              style={{
                marginBottom: 20,
                background: themeColors.bgCard,
                border: `1px solid ${themeColors.border}`,
                borderRadius: 12,
              }}
              headStyle={{
                color: themeColors.textPrimary,
                borderBottom: `1px solid ${themeColors.border}`,
              }}
              bodyStyle={{ padding: 0 }}
            >
              <Table
                dataSource={requests}
                rowKey="id"
                pagination={false}
                columns={[
                  { title: "Employee", dataIndex: "email" },
                  { title: "Date", dataIndex: "date" },
                  { title: "Requested In", dataIndex: "inTime", render: (t, r) => <Space><Tag>New: {t}</Tag><Tag color="red">Old: {r.originalInTime}</Tag></Space> },
                  { title: "Requested Out", dataIndex: "outTime", render: (t, r) => <Space><Tag>New: {t}</Tag><Tag color="red">Old: {r.originalOutTime}</Tag></Space> },
                  { title: "Reason", dataIndex: "reason" },
                  { 
                    title: "Action", 
                    render: (_, r) => (
                      <Space>
                        <Button type="primary" size="small" icon={<CheckOutlined />} onClick={() => handleApproveRequest(r)}>Approve</Button>
                        <Button danger size="small" icon={<CloseOutlined />} onClick={() => handleRejectRequest(r.id)}>Reject</Button>
                      </Space>
                    ) 
                  }
                ]}
              />
            </Card>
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
          {dataSource.length === 0 ? (
            <Empty />
          ) : detailedView ? (
            <Table
              className="screenshot-table"
              columns={columns}
              dataSource={displayedRecords}
              rowKey={(rec) => rec.id || `${rec.date}`}
              scroll={{ x: 2270 }}
              sticky
              pagination={false}
              rowClassName={(record) => {
                if (record.isFilled)
                  return darkMode ? "dark-filled-row" : "light-filled-row";
                if (record.statusType === "absent" || record.isMissing)
                  return darkMode ? "dark-absent-row" : "light-absent-row";
                if (record.isEdited) return darkMode ? "dark-edited-row" : "edited-row";
                if (record.isLeave) {
                  if (record.leaveType === 'Paid') return darkMode ? "dark-paid-leave-row" : "light-paid-leave-row"; 
                  return darkMode ? "dark-unpaid-leave-row" : "light-unpaid-leave-row";
                }
                if (record.isWeekend) return darkMode ? "dark-weekend-row" : "light-weekend-row";
                return "";
              }}
            />
          ) : (
            <Table
              className="screenshot-table"
              columns={cleanColumns}
              dataSource={displayedRecords}
              rowKey={(rec) => rec.id || `${rec.date}`}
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
              Showing {displayedRecords.length} of {dataSource.length} days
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
        </Content>


        {/* EDIT MODAL */}
        <Modal
          open={editOpen}
          title={`Edit Punch - ${currentRecord?.date}`}
          footer={null}
          onCancel={() => setEditOpen(false)}
          styles={{
            content: {
              background: darkMode ? DARK_CARD : "#fff",
            },
          }}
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
            <Form.Item name="inTime" label="In Time" required>
              <Input />
            </Form.Item>
            <Form.Item name="outTime" label="Out Time" required>
              <Input />
            </Form.Item>
            <Form.Item name="punchTimes" label="Punch Times" required>
              <Input />
            </Form.Item>
            <div style={{ textAlign: "right" }}>
              <Button onClick={() => setEditOpen(false)}>Cancel</Button>
              <Button
                type="primary"
                htmlType="submit"
                style={{ marginLeft: 8 }}
              >
                Save
              </Button>
            </div>
          </Form>
        </Modal>
      </Layout>
      <ChatDrawer 
        open={chatOpen} 
        onClose={() => setChatOpen(false)} 
        currentUserEmail={userEmail}
          currentUserName={currentUserName}
          selectedMonth={selectedMonth}
          darkMode={darkMode}
        />

      {/* READ ONLY HOLIDAY MODAL */}
      <Modal 
          open={holidayModalOpen} 
          title="Holidays List" 
          footer={null} 
          onCancel={() => setHolidayModalOpen(false)}
      >
          <List
              bordered
              dataSource={holidays}
              renderItem={(item) => (
                  <List.Item>
                      <List.Item.Meta
                          title={item.name}
                          description={item.date}
                      />
                  </List.Item>
              )}
          />
           <div style={{ marginTop: 16, color: "#888", fontSize: 12 }}>
               Note: Weekends (Sat/Sun) are automatically excluded working days.
           </div>
      </Modal>

    </ConfigProvider>
  );
}
