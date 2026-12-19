import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { DeskTab } from '../types/atlas';
import { useAuth } from './AuthContext';
import {
  markNotificationReadInFirestore,
  persistNotification,
  persistNotificationPrefs,
  subscribeToNotifications,
  subscribeToNotificationPrefs,
} from '../lib/atlasPersistence';

export type NotificationCategory = 'TRADE' | 'INCIDENT' | 'RISK' | 'AI' | 'APP';
export type NotificationSeverity = 'CRITICAL' | 'WARNING' | 'INFO' | 'SUCCESS';

export interface AtlasNotification {
  id: string;
  category: NotificationCategory;
  severity: NotificationSeverity;
  title: string;
  message: string;
  timestampIso: string;
  read: boolean;
  targetTab?: DeskTab;
  symbol?: string;
  incidentId?: string;
  orderId?: string;
  dedupeKey?: string;
}

export interface NotificationPreferences {
  browserPushEnabled: boolean;
  audioChimeEnabled: boolean;
  toastEnabled: boolean;
  categories: Record<NotificationCategory, boolean>;
}

export interface NotifyInput {
  category: NotificationCategory;
  severity: NotificationSeverity;
  title: string;
  message: string;
  targetTab?: DeskTab;
  symbol?: string;
  incidentId?: string;
  orderId?: string;
  dedupeKey?: string;
}

export type BrowserNotificationPermission = 'default' | 'granted' | 'denied' | 'unsupported';

interface NotificationContextValue {
  notifications: AtlasNotification[];
  toasts: AtlasNotification[];
  unreadCount: number;
  drawerOpen: boolean;
  setDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  boxExpanded: boolean;
  setBoxExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  boxFocusSeq: number;
  focusNotificationBox: () => void;
  preferences: NotificationPreferences;
  browserPermission: BrowserNotificationPermission;
  requestBrowserPermission: () => Promise<BrowserNotificationPermission>;
  updatePreferences: (patch: Partial<NotificationPreferences>) => void;
  toggleCategoryPref: (cat: NotificationCategory) => void;
  notify: (input: NotifyInput) => AtlasNotification | null;
  markRead: (id: string) => void;
  markAllRead: () => void;
  dismissToast: (id: string) => void;
  clearNotifications: () => void;
}

const STORAGE_NOTIFS_KEY = 'atlas.notifications.v1';
const STORAGE_PREFS_KEY = 'atlas.notification_prefs.v2';
const MAX_STORED_NOTIFS = 80;
const DEDUPE_WINDOW_MS = 6_000;

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  browserPushEnabled: false,
  audioChimeEnabled: false,
  toastEnabled: false,
  categories: {
    TRADE: true,
    INCIDENT: true,
    RISK: true,
    AI: true,
    APP: true,
  },
};

const NotificationContext = createContext<NotificationContextValue | null>(null);

function playToneChime(severity: NotificationSeverity): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = severity === 'CRITICAL' ? 'triangle' : 'sine';
    osc.frequency.value =
      severity === 'CRITICAL'
        ? 880
        : severity === 'WARNING'
        ? 660
        : severity === 'SUCCESS'
        ? 587
        : 523;
    gain.gain.setValueAtTime(0.04, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.24);
    setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 350);
  } catch {
    // Ignore autoplay / headless audio errors
  }
}

function getInitialBrowserPermission(): BrowserNotificationPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

function loadStoredPrefs(): NotificationPreferences {
  if (typeof window === 'undefined') return DEFAULT_NOTIFICATION_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFS_KEY);
    if (!raw) return DEFAULT_NOTIFICATION_PREFS;
    const parsed = JSON.parse(raw) as Partial<NotificationPreferences>;
    return {
      browserPushEnabled: parsed.browserPushEnabled ?? DEFAULT_NOTIFICATION_PREFS.browserPushEnabled,
      audioChimeEnabled: parsed.audioChimeEnabled ?? DEFAULT_NOTIFICATION_PREFS.audioChimeEnabled,
      toastEnabled: parsed.toastEnabled ?? DEFAULT_NOTIFICATION_PREFS.toastEnabled,
      categories: {
        ...DEFAULT_NOTIFICATION_PREFS.categories,
        ...(parsed.categories ?? {}),
      },
    };
  } catch {
    return DEFAULT_NOTIFICATION_PREFS;
  }
}

function loadStoredNotifications(): AtlasNotification[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_NOTIFS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed.slice(0, MAX_STORED_NOTIFS) as AtlasNotification[]) : [];
  } catch {
    return [];
  }
}

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { authReady, firebaseUser } = useAuth();
  const [notifications, setNotifications] = useState<AtlasNotification[]>(() =>
    loadStoredNotifications()
  );
  const [toasts, setToasts] = useState<AtlasNotification[]>([]);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [boxExpanded, setBoxExpanded] = useState<boolean>(true);
  const [boxFocusSeq, setBoxFocusSeq] = useState<number>(0);
  const [preferences, setPreferences] = useState<NotificationPreferences>(() => loadStoredPrefs());
  const [browserPermission, setBrowserPermission] = useState<BrowserNotificationPermission>(() =>
    getInitialBrowserPermission()
  );

  const focusNotificationBox = useCallback(() => {
    setBoxExpanded(true);
    setDrawerOpen(true);
    setBoxFocusSeq((seq) => seq + 1);
  }, []);

  const recentDedupeRef = useRef<Map<string, number>>(new Map());
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const prefsRef = useRef(preferences);
  prefsRef.current = preferences;
  const firebaseUserRef = useRef(firebaseUser);
  firebaseUserRef.current = firebaseUser;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        STORAGE_NOTIFS_KEY,
        JSON.stringify(notifications.slice(0, MAX_STORED_NOTIFS))
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [notifications]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(preferences));
    } catch {
      // Ignore storage quota errors
    }
  }, [preferences]);

  // Subscribe to Firestore notifications & preferences when signed in via Firebase
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const unsubNotifs = subscribeToNotifications(firebaseUser.uid, (remoteItems) => {
      setNotifications((prev) => {
        const mergedMap = new Map<string, AtlasNotification>();
        for (const item of remoteItems) {
          mergedMap.set(item.id, {
            ...item,
            targetTab: item.targetTab as DeskTab | undefined,
          });
        }
        for (const item of prev) {
          if (!mergedMap.has(item.id)) mergedMap.set(item.id, item);
        }
        return Array.from(mergedMap.values())
          .sort((a, b) => Date.parse(b.timestampIso) - Date.parse(a.timestampIso))
          .slice(0, MAX_STORED_NOTIFS);
      });
    });

    const unsubPrefs = subscribeToNotificationPrefs(firebaseUser.uid, (remotePrefs) => {
      if (remotePrefs) {
        setPreferences((prev) => ({
          ...prev,
          ...remotePrefs,
          categories: { ...prev.categories, ...(remotePrefs.categories ?? {}) },
        }));
      }
    });

    return () => {
      unsubNotifs();
      unsubPrefs();
    };
  }, [authReady, firebaseUser]);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const requestBrowserPermission = useCallback(async (): Promise<BrowserNotificationPermission> => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setBrowserPermission('unsupported');
      return 'unsupported';
    }
    try {
      const result = await Notification.requestPermission();
      setBrowserPermission(result);
      return result;
    } catch {
      return getInitialBrowserPermission();
    }
  }, []);

  const updatePreferences = useCallback((patch: Partial<NotificationPreferences>) => {
    setPreferences((prev) => {
      const next: NotificationPreferences = {
        ...prev,
        ...patch,
        categories: patch.categories ? { ...prev.categories, ...patch.categories } : prev.categories,
      };
      if (firebaseUserRef.current) {
        void persistNotificationPrefs(firebaseUserRef.current.uid, next).catch(() => undefined);
      }
      return next;
    });
  }, []);

  const toggleCategoryPref = useCallback(
    (cat: NotificationCategory) => {
      setPreferences((prev) => {
        const next: NotificationPreferences = {
          ...prev,
          categories: {
            ...prev.categories,
            [cat]: !prev.categories[cat],
          },
        };
        if (firebaseUserRef.current) {
          void persistNotificationPrefs(firebaseUserRef.current.uid, next).catch(() => undefined);
        }
        return next;
      });
    },
    []
  );

  const notify = useCallback(
    (input: NotifyInput): AtlasNotification | null => {
      const activePrefs = prefsRef.current;
      if (!activePrefs.categories[input.category]) {
        return null;
      }

      const dedupeKey =
        input.dedupeKey || `${input.category}:${input.severity}:${input.title}:${input.symbol || ''}`;
      const nowMs = Date.now();
      const prevTs = recentDedupeRef.current.get(dedupeKey);
      if (prevTs && nowMs - prevTs < DEDUPE_WINDOW_MS) {
        return null;
      }
      recentDedupeRef.current.set(dedupeKey, nowMs);
      if (recentDedupeRef.current.size > 120) {
        for (const [k, ts] of recentDedupeRef.current.entries()) {
          if (nowMs - ts > DEDUPE_WINDOW_MS * 2) recentDedupeRef.current.delete(k);
        }
      }

      const item: AtlasNotification = {
        id: `NTF-${nowMs}-${Math.floor(Math.random() * 900 + 100)}`,
        category: input.category,
        severity: input.severity,
        title: input.title,
        message: input.message,
        timestampIso: new Date(nowMs).toISOString(),
        read: false,
        targetTab: input.targetTab,
        symbol: input.symbol,
        incidentId: input.incidentId,
        orderId: input.orderId,
        dedupeKey,
      };

      setNotifications((prev) => [item, ...prev].slice(0, MAX_STORED_NOTIFS));

      if (firebaseUserRef.current) {
        void persistNotification(firebaseUserRef.current.uid, item).catch(() => undefined);
      }

      if (activePrefs.toastEnabled) {
        setToasts((prev) => [item, ...prev].slice(0, 3));
        const ttl = input.severity === 'CRITICAL' ? 9_000 : 6_000;
        const t = setTimeout(() => {
          setToasts((prev) => prev.filter((x) => x.id !== item.id));
          toastTimersRef.current.delete(item.id);
        }, ttl);
        toastTimersRef.current.set(item.id, t);
      }

      if (activePrefs.audioChimeEnabled) {
        playToneChime(input.severity);
      }

      if (
        activePrefs.browserPushEnabled &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification(`ATLAS · ${input.title}`, {
            body: input.message,
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
            tag: dedupeKey,
          });
        } catch {
          // Ignore Notification constructor errors in restricted iframes
        }
      }

      return item;
    },
    []
  );

  const markRead = useCallback((id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    if (firebaseUserRef.current) {
      void markNotificationReadInFirestore(firebaseUserRef.current.uid, id, true).catch(() => undefined);
    }
  }, []);

  const markAllRead = useCallback(() => {
    setNotifications((prev) => {
      const unread = prev.filter((n) => !n.read);
      if (firebaseUserRef.current) {
        for (const item of unread.slice(0, 25)) {
          void markNotificationReadInFirestore(firebaseUserRef.current.uid, item.id, true).catch(
            () => undefined
          );
        }
      }
      return prev.map((n) => ({ ...n, read: true }));
    });
  }, []);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
    setToasts([]);
    toastTimersRef.current.forEach((timer) => clearTimeout(timer));
    toastTimersRef.current.clear();
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        toasts,
        unreadCount,
        drawerOpen,
        setDrawerOpen,
        boxExpanded,
        setBoxExpanded,
        boxFocusSeq,
        focusNotificationBox,
        preferences,
        browserPermission,
        requestBrowserPermission,
        updatePreferences,
        toggleCategoryPref,
        notify,
        markRead,
        markAllRead,
        dismissToast,
        clearNotifications,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
};

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used inside NotificationProvider');
  }
  return ctx;
}

export function useOptionalNotifications(): NotificationContextValue | null {
  return useContext(NotificationContext);
}
