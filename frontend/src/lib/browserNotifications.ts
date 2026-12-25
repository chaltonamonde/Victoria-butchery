import type { RoleNotification } from '../types/domain';

const OS_ALERTS_STORAGE_PREFIX = 'vb_notif_os_alerts:';

export type BrowserAlertPermissionState = 'default' | 'granted' | 'denied' | 'unsupported';

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getBrowserNotificationPermission(): BrowserAlertPermissionState {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  return window.Notification.permission;
}

export function getBrowserAlertsEnabled(userKey: string): boolean {
  if (!isBrowserNotificationSupported()) return false;
  if (window.Notification.permission !== 'granted') return false;
  try {
    const raw = window.localStorage.getItem(`${OS_ALERTS_STORAGE_PREFIX}${userKey}`);
    // Default ON once permission has been explicitly granted unless user turned it off
    return raw !== '0';
  } catch {
    return true;
  }
}

export function setBrowserAlertsEnabled(userKey: string, enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${OS_ALERTS_STORAGE_PREFIX}${userKey}`, enabled ? '1' : '0');
  } catch {
    // ignore quota errors
  }
}

export async function requestBrowserNotificationPermission(
  userKey: string
): Promise<BrowserAlertPermissionState> {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  try {
    const result = await window.Notification.requestPermission();
    if (result === 'granted') {
      setBrowserAlertsEnabled(userKey, true);
    }
    return result;
  } catch {
    return getBrowserNotificationPermission();
  }
}

/**
 * Fires a native desktop/Android Chrome OS notification when permitted and enabled.
 * Clicking the OS notification brings the browser tab to focus and opens the exact item.
 */
export function showNativeBrowserNotification(
  notification: RoleNotification,
  onSelect?: (notification: RoleNotification) => void
): boolean {
  if (!isBrowserNotificationSupported()) return false;
  if (window.Notification.permission !== 'granted') return false;

  const isTabHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  const isHighPriority =
    notification.severity === 'CRITICAL' ||
    notification.severity === 'ACTION_REQUIRED' ||
    notification.severity === 'WARNING';

  // Always show when tab is hidden; while tab is visible, only mirror CRITICAL/ACTION_REQUIRED if desired
  if (!isTabHidden && notification.severity !== 'CRITICAL') {
    return false;
  }
  if (isTabHidden && !isHighPriority && notification.severity === 'INFO') {
    // Still show off-tab notifications cleanly so no action is missed
  }

  try {
    const prefix =
      notification.severity === 'CRITICAL'
        ? '[URGENT] '
        : notification.severity === 'ACTION_REQUIRED'
          ? '[Action Needed] '
          : '';
    const nativeNotif = new window.Notification(`${prefix}${notification.title}`, {
      body: notification.message,
      tag: `vb-notif-${notification.id}`,
      silent: false,
      requireInteraction: notification.severity === 'CRITICAL',
    });

    nativeNotif.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore focus restrictions
      }
      nativeNotif.close();
      onSelect?.(notification);
    };

    if (notification.severity !== 'CRITICAL') {
      window.setTimeout(() => {
        try {
          nativeNotif.close();
        } catch {
          // ignore
        }
      }, 9000);
    }
    return true;
  } catch {
    return false;
  }
}

